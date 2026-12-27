/**
 * Sign in with X: OAuth 2.0 authorization code flow with PKCE (S256).
 * The wallet starts it, X sends the browser back to /v1/identities/x/callback with a code and the state,
 * the server swaps the code for a token, reads GET /2/users/me once (name, picture, banner and bio), links that account and forgets the token.
 * Scopes are the two users/me needs: users.read and tweet.read. RialFi never posts or reads a timeline.
 */
import {communityLogin} from "./community";
import { createHash, randomBytes } from "node:crypto";
import { keccak256, toHex, type Hex } from "viem";
import { formatRlo } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { one } from "../db";
import { openSession, type Session } from "./auth";
import { X_OAUTH, linkIdentity } from "./identities";

const STATE_TTL_MS = 10 * 60_000;
const SCOPES = "users.read tweet.read";
const CALLBACK = "/v1/identities/x/callback";

const b64url = (b: Buffer) => b.toString("base64url");

/** The origin of a request as the browser saw it (a proxy's forwarded host wins). */
function requestOrigin(url: string, headers: { get(name: string): string | null | undefined }) {
  const u = new URL(url);
  const host = headers.get("x-forwarded-host") ?? u.host;
  const proto = headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  return `${proto.split(",")[0]!.trim()}://${host.split(",")[0]!.trim()}`;
}

/** The web app's origin: set, the same origin (the API inside the Next app), or the first CORS origin (local). */
export function appBase(ctx: Ctx, origin: string) {
  return ctx.cfg.appOrigin ?? (ctx.cfg.apiPathPrefix ? origin : ctx.cfg.corsOrigin.split(",")[0]!.trim());
}

export { requestOrigin };

export function xRedirectUri(ctx: Ctx, origin: string) {
  return ctx.cfg.x.redirectUri ?? `${origin}${ctx.cfg.apiPathPrefix}${CALLBACK}`;
}

/** Only a path on our own web app may be the page to come back to. */
function safeReturn(path: unknown, fallback = "/profile") {
  return typeof path === "string" && /^\/(?!\/)[\w\-/?=&.%]*$/.test(path) && !/(^|\/)\.\.(\/|$)|\/\//.test(path) ? path : fallback;
}

export async function startXSignIn(ctx: Ctx, s: Session, req: { url: string; headers: { get(name: string): string | null | undefined } }, body: { returnTo?: unknown }) {
  if (!ctx.cfg.x.clientId) throw new ApiError(503, "X_SIGN_IN_OFF", "Sign in with X is not set up on this server yet");
  const origin = requestOrigin(req.url, req.headers);
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const redirectUri = xRedirectUri(ctx, origin);
  const returnTo = `${appBase(ctx, origin)}${safeReturn(body.returnTo)}`;
  await ctx.db.query("DELETE FROM x_oauth_states WHERE expires_at < $1", [ctx.now()]);
  await ctx.db.query("INSERT INTO x_oauth_states(state, creator_id, code_verifier, redirect_uri, return_to, expires_at) VALUES ($1,$2,$3,$4,$5,$6)", [
    state,
    s.creatorId,
    verifier,
    redirectUri,
    returnTo,
    new Date(ctx.now().getTime() + STATE_TTL_MS),
  ]);
  // The browser goes through our own /go first, which sets a cookie holding the state, so the callback
  // only links an account for the browser that started the sign-in.
  const go = `${origin}${ctx.cfg.apiPathPrefix}/v1/identities/x/go?state=${state}`;
  return { authorizeUrl: go, expiresAt: new Date(ctx.now().getTime() + STATE_TTL_MS).toISOString() };
}

/**
 * Continue with X: the same flow, started without a wallet session. The callback signs in the creator whose
 * wallet already holds this X account. `site` is the checked origin of the page that asked (auth.signInSite).
 */
export async function startXLogin(ctx: Ctx, site: string, req: { url: string; headers: { get(name: string): string | null | undefined } }, body: { returnTo?: unknown }) {
  if (!ctx.cfg.x.clientId) throw new ApiError(503, "X_SIGN_IN_OFF", "Sign in with X is not set up on this server yet");
  const origin = requestOrigin(req.url, req.headers);
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  await ctx.db.query("DELETE FROM x_oauth_states WHERE expires_at < $1", [ctx.now()]);
  await ctx.db.query("INSERT INTO x_oauth_states(state, creator_id, purpose, code_verifier, redirect_uri, return_to, expires_at) VALUES ($1,NULL,'login',$2,$3,$4,$5)", [
    state,
    verifier,
    xRedirectUri(ctx, origin),
    `${site}${safeReturn(body.returnTo, "/")}`,
    new Date(ctx.now().getTime() + STATE_TTL_MS),
  ]);
  return { authorizeUrl: `${origin}${ctx.cfg.apiPathPrefix}/v1/identities/x/go?state=${state}`, expiresAt: new Date(ctx.now().getTime() + STATE_TTL_MS).toISOString() };
}

export const STATE_COOKIE = "rialfi_x_state";
export const cookiePath = (ctx: Ctx) => `${ctx.cfg.apiPathPrefix}/v1/identities/x`;

/** Step two, in the browser: the X authorize URL for a fresh state. */
export async function xAuthorizeUrl(ctx: Ctx, state: string | undefined) {
  if (!ctx.cfg.x.clientId) throw new ApiError(503, "X_SIGN_IN_OFF", "Sign in with X is not set up on this server yet");
  const st = state
    ? await one<{ code_verifier: string; redirect_uri: string }>(ctx.db, "SELECT code_verifier, redirect_uri FROM x_oauth_states WHERE state=$1 AND expires_at > $2", [state, ctx.now()])
    : null;
  if (!st) throw new ApiError(400, "STATE_UNKNOWN", "this sign-in link has expired; start again from RialFi");
  const q = new URLSearchParams({
    response_type: "code",
    client_id: ctx.cfg.x.clientId,
    redirect_uri: st.redirect_uri,
    scope: SCOPES,
    state: state!,
    code_challenge: b64url(createHash("sha256").update(st.code_verifier).digest()),
    code_challenge_method: "S256",
  });
  return `${ctx.cfg.x.authorizeUrl}?${q}`;
}

interface XUser {
  id: string;
  username: string;
  name?: string;
  profile_image_url?: string;
  description?: string;
  profile_banner_url?: string;
}

async function exchange(ctx: Ctx, code: string, verifier: string, redirectUri: string): Promise<string> {
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  const form = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier, client_id: ctx.cfg.x.clientId! });
  if (ctx.cfg.x.clientSecret) headers.authorization = `Basic ${Buffer.from(`${ctx.cfg.x.clientId}:${ctx.cfg.x.clientSecret}`).toString("base64")}`;
  const res = await ctx.http(`${ctx.cfg.x.apiBase}/2/oauth2/token`, { method: "POST", headers, body: form.toString() });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) throw new ApiError(502, "X_TOKEN_FAILED", json.error_description ?? json.error ?? `X refused the sign-in (${res.status})`);
  return json.access_token;
}

async function whoAmI(ctx: Ctx, token: string): Promise<XUser> {
  const res = await ctx.http(`${ctx.cfg.x.apiBase}/2/users/me?user.fields=profile_image_url,name,description,profile_banner_url`, { headers: { authorization: `Bearer ${token}` } });
  const json = (await res.json().catch(() => ({}))) as { data?: XUser; detail?: string; title?: string };
  if (!res.ok || !json.data?.id || !json.data.username) throw new ApiError(502, "X_PROFILE_FAILED", json.detail ?? json.title ?? `X did not return the account (${res.status})`);
  return json.data;
}

async function revoke(ctx: Ctx, token: string) {
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  if (ctx.cfg.x.clientSecret) headers.authorization = `Basic ${Buffer.from(`${ctx.cfg.x.clientId}:${ctx.cfg.x.clientSecret}`).toString("base64")}`;
  const form = new URLSearchParams({ token, token_type_hint: "access_token", client_id: ctx.cfg.x.clientId! });
  await ctx.http(`${ctx.cfg.x.apiBase}/2/oauth2/revoke`, { method: "POST", headers, body: form.toString() }).catch(() => undefined);
}

/** X's default avatar URL is 48px ("_normal"); the 400px one fits the board and the flex card. */
const largeAvatar = (url?: string) => (url && /^https:\/\/pbs\.twimg\.com\//.test(url) ? url.replace(/_normal(\.\w+)$/, "_400x400$1") : null);
/** X serves the banner at several sizes under its base URL; 1500x500 is the full one. */
const bannerOf = (url?: string) => (url && /^https:\/\/pbs\.twimg\.com\/profile_banners\/\d+\/\d+$/.test(url) ? `${url}/1500x500` : null);
/** The bio as X shows it, without stray blank lines. X caps it at 160 characters. */
const bioOf = (text?: string) => (text ? text.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 320) || null : null);

/**
 * Finishes the sign-in and returns where to send the browser: the page it came from, with ?x=connected,
 * or ?x=<reason> when X was cancelled or refused. The state is single use.
 */
export interface XFinish {
  /** Where to send the browser. */
  to: string;
  /** Continue with X only: the session to set as the cookie. */
  session?: { token: string; expiresAt: Date };
}

export async function finishXSignIn(ctx: Ctx, q: { state?: string; code?: string; error?: string; cookie?: string; device?: string | null }): Promise<XFinish> {
  if (!q.state) throw new ApiError(400, "NO_STATE", "this sign-in link is missing its state");
  const st = await one<{ creator_id: string | null; purpose: string; code_verifier: string; redirect_uri: string; return_to: string; expires_at: Date }>(
    ctx.db,
    "DELETE FROM x_oauth_states WHERE state=$1 RETURNING creator_id, purpose, code_verifier, redirect_uri, return_to, expires_at",
    [q.state],
  );
  if (!st) throw new ApiError(400, "STATE_UNKNOWN", "this sign-in link was already used or never started here");
  const back = (status: string, until?: string, welcome?: string): XFinish => {
    const u = new URL(st.return_to);
    u.searchParams.set("x", status);
    if (until) u.searchParams.set("until", until);
    if (welcome) u.searchParams.set("welcome", welcome);
    return { to: u.toString() };
  };
  if (st.expires_at < ctx.now()) return back("expired");
  if (q.cookie !== q.state) return back("failed");
  if (q.error) return back(q.error === "access_denied" ? "cancelled" : "refused");
  if (!q.code) return back("refused");
  if (st.purpose === "login") return finishXLogin(ctx, st, q.code, q.device ?? null, back);
  const creator = await one<{ address: Hex }>(ctx.db, "SELECT rialo_address AS address FROM creators WHERE id=$1", [st.creator_id]);
  if (!creator) return back("failed");
  try {
    const token = await exchange(ctx, q.code, st.code_verifier, st.redirect_uri);
    const user = await whoAmI(ctx, token).finally(() => revoke(ctx, token));
    // X signs in whoever is logged in on x.com, so a switch can come back as the same account.
    const same = await one(ctx.db, "SELECT 1 FROM social_identities WHERE creator_id=$1 AND platform='x_manual' AND platform_user_id=$2 AND is_active AND proof_method=$3", [
      st.creator_id!,
      user.id,
      X_OAUTH,
    ]);
    const linked = await linkIdentity(ctx, st.creator_id!, creator.address, "x_manual", {
      platformUserId: user.id,
      handle: user.username,
      proofMethod: X_OAUTH,
      evidenceHash: keccak256(toHex(`x_oauth2:${user.id}:${q.state}`)),
      displayName: user.name?.slice(0, 64) ?? null,
      avatarUrl: largeAvatar(user.profile_image_url),
      bio: bioOf(user.description),
      bannerUrl: bannerOf(user.profile_banner_url),
    });
    const welcome = BigInt(linked.welcomeAtto) > 0n ? formatRlo(BigInt(linked.welcomeAtto)) : undefined;
    return back(same ? "same" : "connected", undefined, welcome);
  } catch (e) {
    if (e instanceof ApiError && e.code === "WALLET_COOLDOWN") return back("cooldown", String(e.details?.nextMoveAt ?? ""));
    if (e instanceof ApiError) return back(e.code === "ALREADY_CLAIMED" ? "taken" : "failed");
    throw e;
  }
}

/**
 * Continue with X, after X answered: sign in the creator whose wallet holds this X account, refreshing the
 * name, picture, banner and bio from X. New X accounts may contribute before linking a wallet.
 */
async function finishXLogin(
  ctx: Ctx,
  st: { code_verifier: string; redirect_uri: string },
  code: string,
  device: string | null,
  back: (status: string) => XFinish,
): Promise<XFinish> {
  let user: XUser;
  try {
    const token = await exchange(ctx, code, st.code_verifier, st.redirect_uri);
    user = await whoAmI(ctx, token).finally(() => revoke(ctx, token));
  } catch (e) {
    if (e instanceof ApiError) return back("failed");
    throw e;
  }
  const row = await one<{ creator_id: string; address: Hex; suspended: boolean }>(
    ctx.db,
    `SELECT si.creator_id, c.rialo_address AS address, c.is_suspended AS suspended FROM social_identities si JOIN creators c ON c.id=si.creator_id
     WHERE si.platform='x_manual' AND si.platform_user_id=$1 AND si.is_active AND si.proof_method=$2 LIMIT 1`,
    [user.id, X_OAUTH],
  );
  if (!row) {
    const session = await communityLogin(ctx,{id:user.id,handle:user.username});
    return {...back("signedin"),session};
  }
  if (row.suspended) return back("failed");
  await ctx.db.query(
    "UPDATE creators SET avatar_media_id=NULL, updated_at=NOW() WHERE id=$1",
    [row.creator_id],
  );
  await ctx.db.query(
    `UPDATE social_identities SET handle=$2, display_name=COALESCE($3, display_name), avatar_url=COALESCE($4, avatar_url), bio=$5, banner_url=$6
     WHERE creator_id=$1 AND platform='x_manual' AND platform_user_id=$7 AND is_active`,
    [row.creator_id, user.username, user.name?.slice(0, 64) ?? null, largeAvatar(user.profile_image_url), bioOf(user.description), bannerOf(user.profile_banner_url), user.id],
  );
  const session = await openSession(ctx, row.creator_id, row.address, device ? `${device}, with X`.slice(0, 80) : "Signed in with X");
  return { ...back("signedin"), session };
}
