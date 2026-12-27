import { randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import {linkIdentity,X_OAUTH} from "./identities";
import { getAddress, isAddress, verifyMessage,keccak256,toHex } from "viem";
import { createSiweMessage, parseSiweMessage, validateSiweMessage } from "viem/siwe";
import type { Hex } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { one, tx } from "../db";
import { appBase, requestOrigin } from "./x-oauth";

/**
 * Wallet sign-in, built so a stolen or relayed signature is worth nothing:
 *
 * - The request is an EIP-4361 (Sign-In with Ethereum) message bound to this site's domain. Wallets
 *   compare that domain with the page asking for the signature and warn on a mismatch, so a phishing
 *   copy of RialFi cannot get a RialFi sign-in signed without the wallet flagging it.
 * - Every nonce is single use, tied to one address and expires in 10 minutes.
 * - The session lives in an HttpOnly cookie that page scripts cannot read, and in a server-side row
 *   that can be revoked: signing out ends it everywhere, at once.
 * - Requests that change something and carry the cookie must come from one of our own origins (CSRF).
 */

export interface Session {
  creatorId: string;
  address: Hex;
  sessionId: string;
  via: "cookie" | "bearer";
}

export const SESSION_COOKIE = "rialfi_session";
const NONCE_TTL_MS = 10 * 60_000;
/** At most this many sign-in requests per wallet per 10 minutes. */
const NONCE_LIMIT = 10;

const STATEMENT = "Sign in to RialFi. This request will not trigger a transaction or cost any fees, and it cannot move your tokens.";

export interface ReqLike {
  url: string;
  method: string;
  header(name: string): string | undefined;
}

/** The origins RialFi's web app is served from. */
export function allowedOrigins(ctx: Ctx, req: ReqLike): string[] {
  const list = ctx.cfg.corsOrigin.split(",").map((s) => s.trim()).filter(Boolean);
  if (ctx.cfg.appOrigin) list.push(ctx.cfg.appOrigin);
  // On Vercel the API runs inside the web app, so the request's own origin is the app's.
  if (ctx.cfg.apiPathPrefix) list.push(requestOrigin(req.url, { get: (n) => req.header(n) }));
  return [...new Set(list.map((o) => o.replace(/\/$/, "")))];
}

/** The site a sign-in is for: the calling page's origin, which must be ours. */
export function signInSite(ctx: Ctx, req: ReqLike): string {
  const origin = req.header("origin");
  if (origin) {
    if (!allowedOrigins(ctx, req).includes(origin.replace(/\/$/, ""))) throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "sign in from the RialFi site itself");
    return origin.replace(/\/$/, "");
  }
  // No Origin header: a server-side client. Bind to the app's own origin.
  return appBase(ctx, requestOrigin(req.url, { get: (n) => req.header(n) })).replace(/\/$/, "");
}

const chainIdOf = (ctx: Ctx) => ctx.chain.deployment?.chainId ?? 1;

const statementFor = (member?:{id:string;handle:string}|null) => member
  ? `Link this wallet to RialFi X account @${member.handle} (X ID ${member.id}). That account can sign in to RialFi for this wallet. No funds will move.`
  : STATEMENT;

export async function createNonce(ctx: Ctx, rawAddress: string, site: string, member?:{id:string;handle:string}|null) {
  if (!isAddress(rawAddress)) throw new ApiError(400, "INVALID_ADDRESS", "wallet address is not valid");
  const address = getAddress(rawAddress);
  const now = ctx.now();
  const recent = await one<{ n: number }>(ctx.db, "SELECT COUNT(*)::int AS n FROM auth_nonces WHERE rialo_address=$1 AND created_at > $2", [address, new Date(now.getTime() - NONCE_TTL_MS)]);
  if ((recent?.n ?? 0) >= NONCE_LIMIT) throw new ApiError(429, "TOO_MANY_SIGN_INS", "too many sign-in requests for this wallet, wait a few minutes");
  await ctx.db.query("DELETE FROM auth_nonces WHERE expires_at < $1", [new Date(now.getTime() - 24 * 3600_000)]);

  const nonce = randomBytes(16).toString("hex");
  const expiresAt = new Date(now.getTime() + NONCE_TTL_MS);
  const url = new URL(site);
  const message = createSiweMessage({
    address,
    chainId: chainIdOf(ctx),
    domain: url.host,
    uri: url.origin,
    nonce,
    version: "1",
    statement: statementFor(member),
    issuedAt: now,
    expirationTime: expiresAt,
  });
  await ctx.db.query("INSERT INTO auth_nonces(nonce, rialo_address, message, expires_at, domain, created_at) VALUES ($1,$2,$3,$4,$5,$6)", [nonce, address, message, expiresAt, url.host, now]);
  return { nonce, message, domain: url.host, expiresAt: expiresAt.toISOString() };
}

const secret = (ctx: Ctx) => new TextEncoder().encode(ctx.cfg.jwtSecret);

/** "Chrome on macOS" from a user agent; only a label for the session list. */
export function deviceLabel(ua: string | undefined): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : null;
  if (!browser && !os) return null;
  return [browser ?? "A browser", os].filter(Boolean).join(" on ").slice(0, 80);
}

export async function verifyLogin(ctx: Ctx, rawAddress: string, nonce: string, signature: Hex, site: string, device: string | null, member?:{id:string;handle:string}|null) {
  if (!isAddress(rawAddress)) throw new ApiError(400, "INVALID_ADDRESS", "wallet address is not valid");
  if (typeof signature !== "string" || !/^0x[0-9a-fA-F]+$/.test(signature)) throw new ApiError(400, "BAD_SIGNATURE", "wallet signature is not valid");
  const address = getAddress(rawAddress);
  const row = await one<{ message: string; expires_at: Date; used_at: Date | null; rialo_address: string; domain: string | null; purpose: string }>(ctx.db, "SELECT * FROM auth_nonces WHERE nonce=$1", [String(nonce)]);
  // A nonce made for something else (deleting the account) never signs anyone in.
  if (!row || row.purpose !== "sign_in" || row.rialo_address !== address || row.used_at || row.expires_at < ctx.now()) throw new ApiError(401, "NONCE_INVALID", "sign-in request expired, try again");
  // The sign-in must be finished on the same site it was started on.
  const host = new URL(site).host;
  if (row.domain && row.domain !== host) throw new ApiError(401, "WRONG_SITE", "this sign-in request was made for another site");
  const parsed = parseSiweMessage(row.message);
  if (parsed.statement !== statementFor(member)) throw new ApiError(401,"WRONG_SESSION","Your sign-in changed. Please sign again.");
  if (!validateSiweMessage({ message: parsed, address, domain: host, nonce: String(nonce), time: ctx.now() })) throw new ApiError(401, "NONCE_INVALID", "sign-in request expired, try again");
  const ok = await verifyMessage({ address, message: row.message, signature }).catch(() => false);
  if (!ok) throw new ApiError(401, "BAD_SIGNATURE", "wallet signature is not valid");

  const expiresAt = new Date(ctx.now().getTime() + ctx.cfg.sessionTtlHours * 3600_000);
  const { creator, sessionId } = await tx(ctx.db, async (c) => {
    // Single use: a second verify with the same nonce finds used_at set and fails.
    const used = await c.query("UPDATE auth_nonces SET used_at=NOW() WHERE nonce=$1 AND used_at IS NULL", [String(nonce)]);
    if (used.rowCount !== 1) throw new ApiError(401, "NONCE_INVALID", "sign-in request expired, try again");
    const cr = await one<{ id: string; display_name: string | null; current_tier: number; current_rep_score: number }>(
      c,
      `INSERT INTO creators(rialo_address) VALUES ($1)
       ON CONFLICT (rialo_address) DO UPDATE SET updated_at = NOW()
       RETURNING id, display_name, current_tier, current_rep_score`,
      [address],
    );
    await c.query("INSERT INTO creator_streaks(creator_id) VALUES ($1) ON CONFLICT DO NOTHING", [cr!.id]);
    // The wallet signature, first X link, welcome grant and session are one transaction.
    if(member)await linkIdentity(ctx,cr!.id,address,"x_manual",{
      platformUserId:member.id,handle:member.handle,proofMethod:X_OAUTH,
      displayName:member.handle,evidenceHash:keccak256(toHex(`x_oauth2:${member.id}:${nonce}`))
    },c);
    const s = await one<{ id: string }>(c, "INSERT INTO auth_sessions(creator_id, rialo_address, device, expires_at) VALUES ($1,$2,$3,$4) RETURNING id", [cr!.id, address, device, expiresAt]);
    return { creator: cr!, sessionId: s!.id };
  });

  const accessToken = await signSession(ctx, creator.id, address, sessionId, expiresAt);
  return {
    accessToken,
    expiresAt,
    creator: { id: creator.id, address, displayName: creator.display_name, tier: creator.current_tier, repScore: creator.current_rep_score },
  };
}

/** The token for one server-side session: its id is the JWT id, so revoking the row ends the token. */
function signSession(ctx: Ctx, creatorId: string, address: string, sessionId: string, expiresAt: Date) {
  return new SignJWT({ addr: address })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(creatorId)
    .setJti(sessionId)
    .setIssuedAt(ctx.now())
    .setExpirationTime(expiresAt)
    .sign(secret(ctx));
}

/**
 * Opens a session for a creator who proved who they are some other way than a wallet signature
 * (Continue with X). The session acts for the creator's wallet address, but every payment still has to be
 * signed by that wallet.
 */
export async function openSession(ctx: Ctx, creatorId: string, address: string, device: string | null) {
  const expiresAt = new Date(ctx.now().getTime() + ctx.cfg.sessionTtlHours * 3600_000);
  const s = await one<{ id: string }>(ctx.db, "INSERT INTO auth_sessions(creator_id, rialo_address, device, expires_at) VALUES ($1,$2,$3,$4) RETURNING id", [creatorId, address, device, expiresAt]);
  return { token: await signSession(ctx, creatorId, address, s!.id, expiresAt), expiresAt };
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=") || null;
  }
  return null;
}

/** The session behind a request: the HttpOnly cookie (the web app) or a bearer token (API clients). */
export async function sessionFromRequest(ctx: Ctx, req: ReqLike): Promise<Session> {
  const authz = req.header("authorization");
  const bearer = authz?.startsWith("Bearer ") ? authz.slice(7) : null;
  const cookie = readCookie(req.header("cookie"), SESSION_COOKIE);
  const token = bearer ?? cookie;
  if (!token) throw new ApiError(401, "UNAUTHENTICATED", "connect your wallet first");
  let sub: string, addr: Hex, jti: string | undefined;
  try {
    const { payload } = await jwtVerify(token, secret(ctx), { algorithms: ["HS256"], currentDate: ctx.now() });
    sub = payload.sub!;
    addr = payload.addr as Hex;
    jti = payload.jti;
  } catch {
    throw new ApiError(401, "UNAUTHENTICATED", "session expired, connect again");
  }
  // Tokens from before server-side sessions carry no session id: sign in again.
  if (!jti) throw new ApiError(401, "UNAUTHENTICATED", "session expired, connect again");
  const row = await one<{ revoked_at: Date | null; expires_at: Date; creator_id: string; last_seen_at: Date }>(ctx.db, "SELECT revoked_at, expires_at, creator_id, last_seen_at FROM auth_sessions WHERE id=$1", [jti]);
  if (!row || row.revoked_at || row.expires_at < ctx.now() || row.creator_id !== sub) throw new ApiError(401, "UNAUTHENTICATED", "session ended, connect again");

  const via = bearer ? "bearer" : "cookie";
  // A cookie rides along on any request to our API, so a request that changes something must also
  // prove it comes from our own pages.
  if (via === "cookie" && !["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) {
    const origin = req.header("origin");
    if (!origin || !allowedOrigins(ctx, req).includes(origin.replace(/\/$/, ""))) throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "this request did not come from the RialFi site");
  }
  if (ctx.now().getTime() - new Date(row.last_seen_at).getTime() > 5 * 60_000) {
    await ctx.db.query("UPDATE auth_sessions SET last_seen_at=$2 WHERE id=$1", [jti, ctx.now()]);
  }
  return { creatorId: sub, address: addr, sessionId: jti, via };
}

export function sessionCookie(ctx: Ctx, req: ReqLike, value: string, maxAgeSec: number) {
  const secure = new URL(req.url).protocol === "https:" || req.header("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  return `${SESSION_COOKIE}=${value}; Path=${ctx.cfg.apiPathPrefix || "/"}; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
}

export async function listSessions(ctx: Ctx, s: Session) {
  const rows = await ctx.db.query<{ id: string; device: string | null; created_at: Date; last_seen_at: Date; expires_at: Date }>(
    "SELECT id, device, created_at, last_seen_at, expires_at FROM auth_sessions WHERE creator_id=$1 AND revoked_at IS NULL AND expires_at > $2 ORDER BY last_seen_at DESC LIMIT 20",
    [s.creatorId, ctx.now()],
  );
  return {
    sessions: rows.rows.map((r) => ({ id: r.id, device: r.device, createdAt: r.created_at, lastSeenAt: r.last_seen_at, expiresAt: r.expires_at, current: r.id === s.sessionId })),
  };
}

export async function revokeSession(ctx: Ctx, s: Session, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, "NOT_FOUND", "session not found");
  const r = await ctx.db.query("UPDATE auth_sessions SET revoked_at=$3 WHERE id=$1 AND creator_id=$2 AND revoked_at IS NULL", [id, s.creatorId, ctx.now()]);
  if (r.rowCount !== 1) throw new ApiError(404, "NOT_FOUND", "session not found");
  return { revoked: 1, current: id === s.sessionId };
}

/** Ends every session of this wallet, the current one included. */
export async function revokeAllSessions(ctx: Ctx, s: Session) {
  const r = await ctx.db.query("UPDATE auth_sessions SET revoked_at=$2 WHERE creator_id=$1 AND revoked_at IS NULL", [s.creatorId, ctx.now()]);
  return { revoked: r.rowCount ?? 0, current: true };
}
