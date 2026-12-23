/**
 * Deleting an account: only with a fresh signature from the wallet itself, everything the account holds goes,
 * and deleting is no way to collect the welcome $RLO twice or to skip an X account's 30-day wallet wait.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { call, linkX, setupHarness, signInWithX, xIdFor, type User } from "./helpers";

let h: Awaited<ReturnType<typeof setupHarness>>;
const SITE = "http://localhost:3000";

beforeAll(async () => {
  h = await setupHarness("2026-12-22T08:00:00Z");
});
afterAll(async () => h?.db.end());

async function signIn(account: PrivateKeyAccount, handle: string): Promise<User> {
  const n = await call(h.app, "POST", "/v1/auth/nonce", { body: { address: account.address } });
  const signature = await account.signMessage({ message: n.json.message });
  const v = await call(h.app, "POST", "/v1/auth/verify", { body: { address: account.address, nonce: n.json.nonce, signature }, headers: { "x-session-transport": "bearer" } });
  expect(v.status).toBe(200);
  return { account, token: v.json.accessToken, handle };
}

async function startDelete(u: User) {
  const r = await call(h.app, "POST", "/v1/account/delete/start", { token: u.token, headers: { origin: SITE } });
  expect(r.status).toBe(200);
  return r.json as { nonce: string; message: string; domain: string; summary: Record<string, unknown> };
}

async function deleteAccount(u: User, signer: PrivateKeyAccount = u.account) {
  const s = await startDelete(u);
  const signature = await signer.signMessage({ message: s.message });
  return call(h.app, "POST", "/v1/account/delete", { token: u.token, body: { nonce: s.nonce, signature }, headers: { origin: SITE } });
}

const count = async (sql: string, params: unknown[]) => Number((await h.db.query(sql, params)).rows[0].n);

describe("deleting an account", () => {
  it("asks the wallet to sign a plain request that names this site, the wallet and what goes", async () => {
    const u = await signIn(privateKeyToAccount(generatePrivateKey()), "dina");
    await linkX(h.app, u);
    const s = await startDelete(u);
    expect(s.domain).toBe("localhost:3000");
    expect(s.message.startsWith("localhost:3000 asks you to delete your RialFi account.")).toBe(true);
    expect(s.message).toContain(`Wallet: ${u.account.address}`);
    expect(s.message).toContain("cannot be undone");
    expect(s.message).not.toContain("wants you to sign in");
    expect(s.summary).toMatchObject({ address: u.account.address, xHandle: "dina", posts: 0, rloMode: "balance", rloLostAtto: (500n * 10n ** 18n).toString() });
  });

  it("refuses without a session, with another wallet's signature, and with a sign-in signature", async () => {
    const u = await signIn(privateKeyToAccount(generatePrivateKey()), "evan");
    expect((await call(h.app, "POST", "/v1/account/delete/start", { headers: { origin: SITE } })).status).toBe(401);

    const forged = await deleteAccount(u, privateKeyToAccount(generatePrivateKey()));
    expect(forged.status).toBe(401);
    expect(forged.json.error.code).toBe("BAD_SIGNATURE");

    const n = await call(h.app, "POST", "/v1/auth/nonce", { body: { address: u.account.address } });
    const signIn2 = await u.account.signMessage({ message: n.json.message });
    const wrongKind = await call(h.app, "POST", "/v1/account/delete", { token: u.token, body: { nonce: n.json.nonce, signature: signIn2 }, headers: { origin: SITE } });
    expect(wrongKind.json.error.code).toBe("NONCE_INVALID");

    // The other way round: a deletion signature never signs anyone in.
    const s = await startDelete(u);
    const sig = await u.account.signMessage({ message: s.message });
    const v = await call(h.app, "POST", "/v1/auth/verify", { body: { address: u.account.address, nonce: s.nonce, signature: sig } });
    expect(v.status).toBe(401);
    expect(v.json.error.code).toBe("NONCE_INVALID");

    expect((await call(h.app, "GET", "/v1/creators/me", { token: u.token })).status).toBe(200);
  });

  it("refuses a request made on another site and an expired one", async () => {
    const u = await signIn(privateKeyToAccount(generatePrivateKey()), "fay");
    h.cfg.corsOrigin = `${SITE},http://localhost:3001`;
    try {
      const s = await startDelete(u);
      const signature = await u.account.signMessage({ message: s.message });
      const other = await call(h.app, "POST", "/v1/account/delete", { token: u.token, body: { nonce: s.nonce, signature }, headers: { origin: "http://localhost:3001" } });
      expect(other.json.error.code).toBe("WRONG_SITE");
    } finally {
      h.cfg.corsOrigin = SITE;
    }
    const s = await startDelete(u);
    const signature = await u.account.signMessage({ message: s.message });
    h.clock.advanceHours(1);
    const late = await call(h.app, "POST", "/v1/account/delete", { token: u.token, body: { nonce: s.nonce, signature }, headers: { origin: SITE } });
    expect(late.json.error.code).toBe("NONCE_INVALID");
  });

  it("removes the account and everything it holds, signs out every session and cannot be replayed", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const u = await signIn(account, "gus");
    const second = await signIn(account, "gus");
    await linkX(h.app, u);
    const id = (await h.db.query("SELECT id FROM creators WHERE rialo_address=$1", [account.address])).rows[0].id as string;
    const ident = (await h.db.query("SELECT id FROM social_identities WHERE creator_id=$1", [id])).rows[0].id as string;
    const camp = (await h.db.query("SELECT id FROM campaigns LIMIT 1")).rows[0].id as string;
    await h.db.query(
      `INSERT INTO submissions(campaign_id, creator_id, social_identity_id, platform, external_post_id, canonical_url, content_text, content_hash, posted_at, status, final_points)
       VALUES ($1,$2,$3,'x_manual','999','https://x.com/gus/status/999','A post about Rialo', repeat('a',66), NOW(), 'scored', 12.5)`,
      [camp, id, ident],
    );
    const summary = (await startDelete(u)).summary;
    expect(summary).toMatchObject({ posts: 1, points: 12.5 });

    const s = await startDelete(u);
    const signature = await account.signMessage({ message: s.message });
    const r = await call(h.app, "POST", "/v1/account/delete", { token: u.token, body: { nonce: s.nonce, signature }, headers: { origin: SITE } });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ deleted: true, address: account.address, xHandle: "gus" });
    expect(r.headers.get("set-cookie")).toMatch(/Max-Age=0/);

    for (const t of ["creators WHERE id=$1", "submissions WHERE creator_id=$1", "social_identities WHERE creator_id=$1", "auth_sessions WHERE creator_id=$1", "rlo_ledger WHERE creator_id=$1"])
      expect(await count(`SELECT COUNT(*) AS n FROM ${t}`, [id])).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM wallet_reputation WHERE address=$1", [account.address])).toBe(0);
    // Both sessions end: the one that asked and the other browser.
    expect((await call(h.app, "GET", "/v1/creators/me", { token: u.token })).status).toBe(401);
    expect((await call(h.app, "GET", "/v1/creators/me", { token: second.token })).status).toBe(401);
    // The same signature again does nothing.
    const replay = await call(h.app, "POST", "/v1/account/delete", { token: u.token, body: { nonce: s.nonce, signature }, headers: { origin: SITE } });
    expect(replay.status).toBe(401);
  });

  it("is no way to get the welcome $RLO twice or to skip the 30-day wallet wait", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const u = await signIn(account, "hana");
    expect((await linkX(h.app, u)).location).toContain("welcome=500");
    expect((await deleteAccount(u)).status).toBe(200);

    // The kept records point at no account.
    const grant = await h.db.query("SELECT creator_id, rialo_address FROM rlo_welcome_grants WHERE platform_user_id=$1", [xIdFor("hana")]);
    expect(grant.rows[0]).toEqual({ creator_id: null, rialo_address: account.address });

    // Another wallet waits 30 days to take the X account.
    const other = await signIn(privateKeyToAccount(generatePrivateKey()), "hana");
    const blocked = await signInWithX(h.app, other);
    expect(blocked.location).toContain("x=cooldown");
    const until = new URL(blocked.location!).searchParams.get("until")!;
    expect(new Date(until).getTime() - h.clock.now().getTime()).toBeGreaterThan(29 * 86_400_000);

    // The same wallet may come back at once, as a new account with no welcome grant.
    const back = await signIn(account, "hana");
    const relinked = await linkX(h.app, back);
    expect(relinked.location).not.toContain("welcome=");
    const led = await call(h.app, "GET", "/v1/rlo/ledger", { token: back.token });
    expect(led.json.summary.balanceAtto).toBe("0");

    // A fresh wallet with a fresh X account still gets its welcome.
    const newcomer = await signIn(privateKeyToAccount(generatePrivateKey()), "ines");
    expect((await linkX(h.app, newcomer)).location).toContain("welcome=500");
  });

  it("after 30 days another wallet may take the X account, still without a second welcome", async () => {
    const u = await signIn(privateKeyToAccount(generatePrivateKey()), "jon");
    await linkX(h.app, u);
    expect((await deleteAccount(u)).status).toBe(200);
    h.clock.advanceHours(24 * 31);
    const other = await signIn(privateKeyToAccount(generatePrivateKey()), "jon");
    const r = await linkX(h.app, other);
    expect(r.location).not.toContain("welcome=");
  });

  it("waits while a dispute is open", async () => {
    const u = await signIn(privateKeyToAccount(generatePrivateKey()), "kai");
    await linkX(h.app, u);
    const id = (await h.db.query("SELECT id FROM creators WHERE rialo_address=$1", [u.account.address])).rows[0].id as string;
    const ident = (await h.db.query("SELECT id FROM social_identities WHERE creator_id=$1", [id])).rows[0].id as string;
    const camp = (await h.db.query("SELECT id FROM campaigns LIMIT 1")).rows[0].id as string;
    const sub = await h.db.query(
      `INSERT INTO submissions(campaign_id, creator_id, social_identity_id, platform, external_post_id, canonical_url, content_text, content_hash, posted_at, status, final_points)
       VALUES ($1,$2,$3,'x_manual','1001','https://x.com/kai/status/1001','Rialo thread', repeat('b',66), NOW(), 'disputed', 4) RETURNING id`,
      [camp, id, ident],
    );
    const challenger = await signIn(privateKeyToAccount(generatePrivateKey()), "lea");
    const cid = (await h.db.query("SELECT id FROM creators WHERE rialo_address=$1", [challenger.account.address])).rows[0].id as string;
    await h.db.query("INSERT INTO disputes(submission_id, challenger_id, reason_code, evidence_cid, bond_amount_atto) VALUES ($1,$2,'copied','none',0)", [sub.rows[0].id, cid]);
    const r = await deleteAccount(u);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("OPEN_DISPUTE");
    expect((await call(h.app, "GET", "/v1/creators/me", { token: u.token })).status).toBe(200);
  });
});
