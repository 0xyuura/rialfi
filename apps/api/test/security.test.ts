/**
 * Wallet security: Sign-In with Ethereum bound to RialFi's own site, single-use nonces with a rate limit,
 * an HttpOnly session cookie that page scripts cannot read, server-side sessions that sign-out ends at once,
 * and an Origin check on every cookie request that changes something.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { parseSiweMessage } from "viem/siwe";
import { call, setupHarness } from "./helpers";

let h: Awaited<ReturnType<typeof setupHarness>>;
const SITE = "http://localhost:3000";

beforeAll(async () => {
  h = await setupHarness("2026-12-22T08:00:00Z");
  h.cfg.sessionTtlHours = 12;
});
afterAll(async () => h?.db.end());

const fresh = () => privateKeyToAccount(generatePrivateKey());

async function signIn(origin = SITE, account = fresh()) {
  const n = await call(h.app, "POST", "/v1/auth/nonce", { body: { address: account.address }, headers: { origin } });
  const signature = await account.signMessage({ message: n.json.message });
  const v = await call(h.app, "POST", "/v1/auth/verify", { body: { address: account.address, nonce: n.json.nonce, signature }, headers: { origin } });
  const setCookie = v.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0]!;
  return { account, n, v, setCookie, cookie };
}

describe("Sign-In with Ethereum", () => {
  it("asks for an EIP-4361 message bound to the RialFi site, its chain and a fresh nonce", async () => {
    const account = fresh();
    const n = await call(h.app, "POST", "/v1/auth/nonce", { body: { address: account.address }, headers: { origin: SITE } });
    expect(n.status).toBe(200);
    const m = parseSiweMessage(n.json.message);
    expect(m.domain).toBe("localhost:3000");
    expect(m.uri).toBe(SITE);
    expect(m.address).toBe(account.address);
    expect(m.nonce).toBe(n.json.nonce);
    expect(m.version).toBe("1");
    expect(m.expirationTime!.getTime() - m.issuedAt!.getTime()).toBe(10 * 60_000);
    expect(n.json.message).toMatch(/^localhost:3000 wants you to sign in with your Ethereum account:/);
    expect(n.json.message).toContain("cannot move your tokens");
  });

  it("refuses to start a sign-in for a page on another site", async () => {
    const n = await call(h.app, "POST", "/v1/auth/nonce", { body: { address: fresh().address }, headers: { origin: "https://rialfi-airdrop.example" } });
    expect(n.status).toBe(403);
    expect(n.json.error.code).toBe("ORIGIN_NOT_ALLOWED");
  });

  it("refuses to finish a sign-in on a different site than it started on", async () => {
    h.cfg.corsOrigin = `${SITE},http://localhost:3001`;
    try {
      const account = fresh();
      const n = await call(h.app, "POST", "/v1/auth/nonce", { body: { address: account.address }, headers: { origin: SITE } });
      const signature = await account.signMessage({ message: n.json.message });
      const v = await call(h.app, "POST", "/v1/auth/verify", { body: { address: account.address, nonce: n.json.nonce, signature }, headers: { origin: "http://localhost:3001" } });
      expect(v.status).toBe(401);
      expect(v.json.error.code).toBe("WRONG_SITE");
    } finally {
      h.cfg.corsOrigin = SITE;
    }
  });

  it("accepts each signature once, only from the wallet it names", async () => {
    const account = fresh();
    const n = await call(h.app, "POST", "/v1/auth/nonce", { body: { address: account.address }, headers: { origin: SITE } });
    const forged = await fresh().signMessage({ message: n.json.message });
    const bad = await call(h.app, "POST", "/v1/auth/verify", { body: { address: account.address, nonce: n.json.nonce, signature: forged }, headers: { origin: SITE } });
    expect(bad.json.error.code).toBe("BAD_SIGNATURE");
    const signature = await account.signMessage({ message: n.json.message });
    const ok = await call(h.app, "POST", "/v1/auth/verify", { body: { address: account.address, nonce: n.json.nonce, signature }, headers: { origin: SITE } });
    expect(ok.status).toBe(200);
    const replay = await call(h.app, "POST", "/v1/auth/verify", { body: { address: account.address, nonce: n.json.nonce, signature }, headers: { origin: SITE } });
    expect(replay.status).toBe(401);
    expect(replay.json.error.code).toBe("NONCE_INVALID");
  });

  it("lets a sign-in request expire after 10 minutes", async () => {
    const account = fresh();
    const n = await call(h.app, "POST", "/v1/auth/nonce", { body: { address: account.address }, headers: { origin: SITE } });
    const signature = await account.signMessage({ message: n.json.message });
    h.clock.advanceHours(11 / 60);
    const v = await call(h.app, "POST", "/v1/auth/verify", { body: { address: account.address, nonce: n.json.nonce, signature }, headers: { origin: SITE } });
    expect(v.json.error.code).toBe("NONCE_INVALID");
  });

  it("limits sign-in requests to 10 per wallet per 10 minutes", async () => {
    const address = fresh().address;
    for (let i = 0; i < 10; i++) expect((await call(h.app, "POST", "/v1/auth/nonce", { body: { address }, headers: { origin: SITE } })).status).toBe(200);
    const over = await call(h.app, "POST", "/v1/auth/nonce", { body: { address }, headers: { origin: SITE } });
    expect(over.status).toBe(429);
    h.clock.advanceHours(11 / 60);
    expect((await call(h.app, "POST", "/v1/auth/nonce", { body: { address }, headers: { origin: SITE } })).status).toBe(200);
  });
});

describe("sessions", () => {
  it("keeps the browser session in an HttpOnly, SameSite=Strict cookie and never hands the token to page scripts", async () => {
    const { v, setCookie } = await signIn();
    expect(v.status).toBe(200);
    expect(v.json.accessToken).toBeUndefined();
    expect(setCookie).toMatch(/^rialfi_session=ey/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Max-Age=43200");
  });

  it("reads with the cookie, and changes something only when the request comes from the RialFi site", async () => {
    const { cookie } = await signIn();
    expect((await call(h.app, "GET", "/v1/creators/me", { headers: { cookie } })).status).toBe(200);
    const forged = await call(h.app, "PATCH", "/v1/creators/me", { body: { displayName: "Owned" }, headers: { cookie, origin: "https://evil.example" } });
    expect(forged.status).toBe(403);
    expect(forged.json.error.code).toBe("ORIGIN_NOT_ALLOWED");
    const noOrigin = await call(h.app, "PATCH", "/v1/creators/me", { body: { displayName: "Owned" }, headers: { cookie } });
    expect(noOrigin.status).toBe(403);
    const ok = await call(h.app, "PATCH", "/v1/creators/me", { body: { displayName: "Ada" }, headers: { cookie, origin: SITE } });
    expect(ok.status).toBe(200);
  });

  it("lists the wallet's sessions; signing out ends one at once, and signing out everywhere ends them all", async () => {
    const account = fresh();
    const a = await signIn(SITE, account);
    const b = await signIn(SITE, account);
    const list = await call(h.app, "GET", "/v1/auth/sessions", { headers: { cookie: a.cookie } });
    expect(list.json.sessions).toHaveLength(2);
    expect(list.json.sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

    const out = await call(h.app, "POST", "/v1/auth/logout", { headers: { cookie: b.cookie, origin: SITE } });
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await call(h.app, "GET", "/v1/creators/me", { headers: { cookie: b.cookie } })).status).toBe(401);
    expect((await call(h.app, "GET", "/v1/creators/me", { headers: { cookie: a.cookie } })).status).toBe(200);

    const c = await signIn(SITE, account);
    const all = await call(h.app, "POST", "/v1/auth/sessions/revoke-all", { headers: { cookie: c.cookie, origin: SITE } });
    expect(all.json.revoked).toBe(2);
    for (const s of [a, c]) expect((await call(h.app, "GET", "/v1/creators/me", { headers: { cookie: s.cookie } })).status).toBe(401);
  });

  it("ends a session after 12 hours", async () => {
    const { cookie } = await signIn();
    h.clock.advanceHours(11);
    expect((await call(h.app, "GET", "/v1/creators/me", { headers: { cookie } })).status).toBe(200);
    h.clock.advanceHours(1.1);
    expect((await call(h.app, "GET", "/v1/creators/me", { headers: { cookie } })).status).toBe(401);
  });

  it("refuses a token with no server-side session behind it, even when correctly signed", async () => {
    const { v } = await signIn();
    const token = await new SignJWT({ addr: v.json.creator.address })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(v.json.creator.id)
      .setIssuedAt(h.clock.now())
      .setExpirationTime(new Date(h.clock.now().getTime() + 3600_000))
      .sign(new TextEncoder().encode(h.cfg.jwtSecret));
    expect((await call(h.app, "GET", "/v1/creators/me", { token })).status).toBe(401);
    const unsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: v.json.creator.id, jti: "x" })).toString("base64url")}.`;
    expect((await call(h.app, "GET", "/v1/creators/me", { token: unsigned })).status).toBe(401);
  });

  it("answers with headers that forbid framing and type sniffing", async () => {
    const r = await h.app.request("/v1/config");
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });
});
