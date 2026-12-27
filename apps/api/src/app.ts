import * as community from "./services/community";
import {explore,mindshare} from "./services/discovery";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { ENABLED_PLATFORMS, RLO_BALANCE, RLO_CONFIG, SMART_ENGAGEMENT, TIERS, type Hex } from "@rialfi/core";
import { ApiError, createEmbedder, defaultAdapters, type Ctx } from "./context";
import { ChainError, createChain } from "./chain";
import { createDb, one } from "./db";
import { createPanel, scoringReady } from "./evaluators/index";
import type { Config } from "./config";
import { createNonce, deviceLabel, listSessions, revokeAllSessions, revokeSession, sessionCookie, sessionFromRequest, signInSite, verifyLogin, type ReqLike, type Session } from "./services/auth";
import { disconnectX, listIdentities } from "./services/identities";
import { confirmDeletion, deletionSummary, startDeletion } from "./services/account";
import { searchCreators } from "./services/search";
import { STATE_COOKIE, appBase, cookiePath, finishXSignIn, requestOrigin, startXLogin, startXSignIn, xAuthorizeUrl } from "./services/x-oauth";
import { checkinStatus, doCheckin } from "./services/checkin";
import { createSubmission, getSubmission, listMySubmissions, preflight, refreshEngagement } from "./services/submissions";
import { maintainSnapshots, snapshotStatus } from "./services/snapshots";
import { campaignLeaderboard, createCampaign, getCampaign, listCampaigns } from "./services/campaigns";
import { checkGate, claimGate, creatorProof, faucet, ledger, listGates, me, myGateClaims, publicCreator, publicProfile, updateMe } from "./services/creators";
import { MEDIA_LIMITS, parseKind, readMedia, removeMedia, uploadMedia } from "./services/media";
import { getDispute, listMyDisputes, openDispute, resolveOpenDisputes } from "./services/disputes";
import { runWorkerOnce } from "./services/worker";
import { circles, leaderboard, syncLeaderboard } from "./services/tiers";
import { logEngagement, myEngagements } from "./services/engagements";
import { createWalletReader, myWalletReputation } from "./services/wallet-rep";

export function createContext(cfg: Config, overrides: Partial<Ctx> = {}): Ctx {
  return {
    db: overrides.db ?? createDb(cfg.databaseUrl),
    cfg,
    chain: overrides.chain ?? createChain(cfg),
    panel: overrides.panel ?? createPanel(cfg),
    adapters: overrides.adapters ?? defaultAdapters(cfg),
    embed: overrides.embed ?? createEmbedder(),
    now: overrides.now ?? (() => new Date()),
    http: overrides.http ?? ((input, init) => fetch(input, init)),
    walletReader: overrides.walletReader ?? createWalletReader(cfg),
  };
}

async function body<T = Record<string, unknown>>(c: Context): Promise<T> {
  let v: unknown;
  try {
    v = await c.req.json();
  } catch {
    throw new ApiError(400, "INVALID_JSON", "request body must be JSON");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ApiError(400, "INVALID_JSON", "request body must be a JSON object");
  // Postgres text cannot hold NUL characters.
  if (JSON.stringify(v).includes("\\u0000")) throw new ApiError(400, "INVALID_JSON", "request body contains a NUL character");
  return v as T;
}

export function createApp(ctx: Ctx) {
  const app = new Hono();
  const R = (c: Context): ReqLike => ({ url: c.req.url, method: c.req.method, header: (n) => c.req.header(n) });
  const auth = async (c: Context): Promise<Session> => {
    const s = await sessionFromRequest(ctx, R(c));
    // A suspended creator can still read, but not submit, check in, appeal or change anything.
    if (c.req.method !== "GET") {
      const r = await one<{ is_suspended: boolean }>(ctx.db, "SELECT is_suspended FROM creators WHERE id=$1", [s.creatorId]);
      if (r?.is_suspended) throw new ApiError(403, "SUSPENDED", "this account is suspended");
    }
    return s;
  };
  const admin = (c: Context) => {
    if (!ctx.cfg.adminToken || (ctx.cfg.adminToken === "dev-admin" && !ctx.cfg.demoMode) || c.req.header("x-admin-token") !== ctx.cfg.adminToken) throw new ApiError(401, "ADMIN_ONLY", "admin token required");
  };

  // Postgres text cannot hold NUL characters: refuse them in the path and query up front.
  app.use("*", async (c, next) => {
    if (/%00/.test(c.req.url)) throw new ApiError(400, "INVALID_PARAM", "the request contains a NUL character");
    await next();
  });
  app.use("*", cors({ origin: ctx.cfg.corsOrigin.split(",").map((o) => o.trim()), credentials: true, allowHeaders: ["content-type", "authorization", "x-admin-token"], allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"] }));
  // API responses are data, never pages: no framing, no type sniffing, no referrer, HTTPS only.
  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], imgSrc: ["'self'"] },
      crossOriginResourcePolicy: "same-site",
      crossOriginOpenerPolicy: false,
      referrerPolicy: "no-referrer",
      xFrameOptions: "DENY",
    }),
  );
  // Rank and tier move at the 6-hour leaderboard sync: take it on the first request after each boundary,
  // so tier checks (campaign minimums, gates, smart engagement weights) never read a stale tier.
  app.use("/v1/*", async (c, next) => {
    if (!c.req.path.startsWith("/v1/media/")) await syncLeaderboard(ctx);
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: { code: err.code, message: err.message, details: err.details ?? null } }, err.status as 400);
    if (err instanceof ChainError) return c.json({ error: { code: err.code, message: err.message, details: null } }, 502);
    console.error(err);
    return c.json({ error: { code: "INTERNAL", message: "something went wrong on the server", details: null } }, 500);
  });
  app.notFound((c) => c.json({ error: { code: "NOT_FOUND", message: "no such endpoint", details: null } }, 404));

  app.get("/health", async (c) => {
    await ctx.db.query("SELECT 1");
    return c.json({ ok: true });
  });

  /** Public runtime config for the web app (modes, contracts, $RLO params). */
  app.get("/v1/config", async (c) =>
    c.json({
      demoMode: ctx.cfg.demoMode,
      walletConnectProjectId: ctx.cfg.walletConnectProjectId,
      xSignIn: Boolean(ctx.cfg.x.clientId),
      // Without a chain, $RLO is the in-app balance kept in the ledger.
      rloMode: ctx.chain.enabled ? "onchain" : "balance",
      rloBalance: Object.fromEntries(Object.entries(RLO_BALANCE).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])),
      panelMode: await scoringReady(ctx.panel) ? ctx.panel.mode : "unavailable",
      panelModels: [...ctx.panel.round1, ...ctx.panel.escalation].map((e) => ({ provider: e.provider, modelId: e.modelId })),
      faucet: ctx.cfg.faucetEnabled,
      chain: ctx.chain.deployment ? { ...ctx.chain.deployment, rpcUrl: ctx.cfg.rpcUrl, treasury: ctx.chain.treasury } : null,
      rlo: Object.fromEntries(Object.entries(RLO_CONFIG).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])),
      platforms: ENABLED_PLATFORMS,
      tiers: TIERS.map((t) => ({ id: t.id, name: t.name, topPct: t.id === 0 ? null : t.topPct, perks: t.perks })),
      smartEngagement: SMART_ENGAGEMENT,
    }),
  );

  /* auth: Sign-In with Ethereum, then an HttpOnly session cookie (see services/auth.ts) */
  app.post("/v1/auth/nonce", async (c) => {
    c.header("cache-control", "no-store");
    const b=await body(c);
    const member=b.linkX===true ? await community.communitySession(ctx,R(c)) : null;
    if(b.linkX===true && !member)throw new ApiError(401,"UNAUTHENTICATED","Sign in with X again.");
    return c.json(await createNonce(ctx, String(b.address ?? ""), signInSite(ctx, R(c)),member));
  });
  app.post("/v1/auth/verify", async (c) => {
    const b = await body<{ address: string; nonce: string; signature: Hex; linkX?:boolean }>(c);
    const member=b.linkX===true ? await community.communitySession(ctx,R(c)) : null;
    if(b.linkX===true && !member)throw new ApiError(401,"UNAUTHENTICATED","Sign in with X again.");
    const r = await verifyLogin(ctx, String(b.address ?? ""), String(b.nonce ?? ""), b.signature, signInSite(ctx, R(c)), deviceLabel(c.req.header("user-agent")),member);
    c.header("set-cookie", sessionCookie(ctx, R(c), r.accessToken, Math.floor((r.expiresAt.getTime() - ctx.now().getTime()) / 1000)));
    c.header("cache-control", "no-store");
    // The browser keeps the session only in the HttpOnly cookie. API clients that ask for it get the token.
    const bearer = c.req.header("x-session-transport") === "bearer";
    return c.json({ ...(bearer ? { accessToken: r.accessToken } : {}), expiresAt: r.expiresAt.toISOString(), creator: r.creator });
  });
  app.post("/v1/auth/logout", async (c) => {
    await community.communitySession(ctx,R(c),true);
    const s = await auth(c).catch(() => null);
    if (s) await revokeSession(ctx, s, s.sessionId).catch(() => null);
    c.header("set-cookie", sessionCookie(ctx, R(c), "", 0));
    return c.json({ ok: true });
  });
  app.get("/v1/auth/sessions", async (c) => {
    c.header("cache-control", "no-store");
    return c.json(await listSessions(ctx, await auth(c)));
  });
  app.delete("/v1/auth/sessions/:id", async (c) => {
    const r = await revokeSession(ctx, await auth(c), c.req.param("id"));
    if (r.current) c.header("set-cookie", sessionCookie(ctx, R(c), "", 0));
    return c.json(r);
  });
  app.post("/v1/auth/sessions/revoke-all", async (c) => {
    const r = await revokeAllSessions(ctx, await auth(c));
    c.header("set-cookie", sessionCookie(ctx, R(c), "", 0));
    return c.json(r);
  });

  /* account deletion: the wallet signs a request naming this site, then everything the account holds goes */
  app.get("/v1/account/delete", async (c) => {
    c.header("cache-control", "no-store");
    return c.json(await deletionSummary(ctx, await auth(c)));
  });
  app.post("/v1/account/delete/start", async (c) => {
    const s = await auth(c);
    c.header("cache-control", "no-store");
    return c.json(await startDeletion(ctx, s, signInSite(ctx, R(c))));
  });
  app.post("/v1/account/delete", async (c) => {
    const s = await auth(c);
    const b = await body<{ nonce: string; signature: Hex }>(c);
    const r = await confirmDeletion(ctx, s, String(b.nonce ?? ""), b.signature, signInSite(ctx, R(c)));
    c.header("set-cookie", sessionCookie(ctx, R(c), "", 0));
    c.header("cache-control", "no-store");
    return c.json(r);
  });

  /* identities */
  /* Sign in with X: start (wallet session) → /go (sets the state cookie, sends the browser to X) → callback */
  app.post("/v1/identities/x/start", async (c) => {
    const s = await auth(c);
    const b = await body<{ returnTo?: string }>(c).catch(() => ({}) as { returnTo?: string });
    return c.json(await startXSignIn(ctx, s, { url: c.req.url, headers: { get: (n) => c.req.header(n) } }, b));
  });
  app.get("/v1/identities/x/go", async (c) => {
    const state = c.req.query("state");
    const to = await xAuthorizeUrl(ctx, state);
    const secure = new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https";
    c.header("set-cookie", `${STATE_COOKIE}=${state}; Path=${cookiePath(ctx)}; Max-Age=600; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`);
    c.header("cache-control", "no-store");
    return c.redirect(to, 302);
  });
  app.get("/v1/identities/x/callback", async (c) => {
    const cookie = /(?:^|;\s*)rialfi_x_state=([^;]+)/.exec(c.req.header("cookie") ?? "")?.[1];
    const done = await finishXSignIn(ctx, { state: c.req.query("state"), code: c.req.query("code"), error: c.req.query("error"), cookie, device: deviceLabel(c.req.header("user-agent")) }).catch((e) => {
      // A used or unknown link (a refresh, a second tab): back to the Passport rather than a JSON error.
      if (!(e instanceof ApiError)) throw e;
      return { to: `${appBase(ctx, requestOrigin(c.req.url, { get: (n) => c.req.header(n) }))}/profile?x=expired`, session: undefined };
    });
    c.header("set-cookie", `${STATE_COOKIE}=; Path=${cookiePath(ctx)}; Max-Age=0; HttpOnly; SameSite=Lax`);
    if (done.session) c.header("set-cookie", sessionCookie(ctx, R(c), done.session.token, ctx.cfg.sessionTtlHours * 3600), { append: true });
    c.header("cache-control", "no-store");
    return c.redirect(done.to, 302);
  });
  /* X signs in an existing creator or starts a community account without a wallet. */
  app.post("/v1/auth/x/start", async (c) => {
    const site = signInSite(ctx, R(c));
    const b = await body<{ returnTo?: string }>(c).catch(() => ({}) as { returnTo?: string });
    c.header("cache-control", "no-store");
    return c.json(await startXLogin(ctx, site, { url: c.req.url, headers: { get: (n) => c.req.header(n) } }, b));
  });
  /* Who the session cookie belongs to: how the page learns it was signed in by Continue with X. */
  app.get("/v1/auth/session", async (c) => {
    c.header("cache-control","no-store");
    const member = await community.communitySession(ctx,R(c));
    if(member) return c.json({address:null,handle:member.handle});
    const s = await auth(c);
    return c.json({ address: s.address, creatorId: s.creatorId });
  });
  app.get("/v1/identities", async (c) => c.json(await listIdentities(ctx, (await auth(c)).creatorId)));
  app.delete("/v1/identities/x", async (c) => c.json(await disconnectX(ctx, await auth(c))));

  const member = async(c:Context)=>{
    c.header("cache-control","private, no-store");
    return await community.communitySession(ctx,R(c)) ?? community.linkedMember(ctx,await auth(c));
  };
  app.get("/v1/mindshare",async c=>c.json(await mindshare(ctx,c.req.query("window"))));
  app.get("/v1/explore",async c=>c.json(await explore(ctx,c.req.query())));
  app.get("/v1/contributions/mine",async c=>c.json(await community.mine(ctx,await member(c))));
  app.post("/v1/contributions",async c=>c.json(await community.submitProof(ctx,await member(c),await body(c)),201));
  app.get("/v1/admin/contributions",async c=>{
    admin(c);
    c.header("cache-control","no-store");
    return c.json(await community.queue(ctx));
  });
  app.post("/v1/admin/contributions/:id",async c=>{
    admin(c);
    return c.json(await community.review(ctx,c.req.param("id"),await body(c)));
  });

  /* creators */
  app.get("/v1/creators/me", async (c) => c.json(await me(ctx, await auth(c))));
  app.get("/v1/creators/me/wallet-reputation", async (c) => c.json(await myWalletReputation(ctx, await auth(c))));
  app.patch("/v1/creators/me", async (c) => c.json(await updateMe(ctx, await auth(c), await body(c))));
  app.get("/v1/creators/search", async (c) => c.json(await searchCreators(ctx, c.req.query("q") ?? "", Number(c.req.query("limit")) || undefined)));
  app.get("/v1/creators/:address", async (c) => c.json(await publicCreator(ctx, c.req.param("address")!)));
  app.get("/v1/profiles/:key", async (c) => c.json(await publicProfile(ctx, c.req.param("key")!)));
  app.put("/v1/creators/me/media/:kind", async (c) => {
    const s = await auth(c);
    const kind = parseKind(c.req.param("kind"));
    const declared = Number(c.req.header("content-length") ?? 0);
    if (declared > MEDIA_LIMITS[kind]) throw new ApiError(413, "FILE_TOO_LARGE", `the ${kind} can be at most ${Math.round(MEDIA_LIMITS[kind] / 1024)} KB`);
    return c.json(await uploadMedia(ctx, s, kind, new Uint8Array(await c.req.arrayBuffer())));
  });
  app.delete("/v1/creators/me/media/:kind", async (c) => c.json(await removeMedia(ctx, await auth(c), parseKind(c.req.param("kind")))));
  app.get("/v1/media/:id", async (c) => {
    const m = await readMedia(ctx, c.req.param("id")!);
    return c.body(new Uint8Array(m.bytes), 200, {
      "content-type": m.mime,
      // A new upload gets a new id, so a given URL never changes.
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
  });

  /* submissions */
  app.post("/v1/submissions/preflight", async (c) => {
    const s = await auth(c);
    return c.json(await preflight(ctx, s, await body(c)));
  });
  app.post("/v1/submissions", async (c) => {
    const s = await auth(c);
    return c.json(await createSubmission(ctx, s, await body(c)), 202);
  });
  app.get("/v1/submissions", async (c) => c.json(await listMySubmissions(ctx, await auth(c))));
  app.get("/v1/submissions/:id", async (c) => c.json(await getSubmission(ctx, c.req.param("id")!)));
  app.post("/v1/submissions/:id/refresh-engagement", async (c) => {
    const s = await auth(c);
    return c.json(await refreshEngagement(ctx, s, c.req.param("id")!, await body(c).catch(() => ({}))));
  });

  /* standings snapshots (all-time, one per 6-hour sync, anchored on ScoreRoot) */
  app.get("/v1/snapshots/status", async (c) => c.json(await snapshotStatus(ctx)));
  app.get("/v1/snapshots/:root/proof/:address", async (c) => c.json(await creatorProof(ctx, c.req.param("root")!, c.req.param("address")!)));

  /* points ranking (tiers) and smart engagement */
  app.get("/v1/ranking", async (c) => {
    const s = c.req.header("authorization") ? await auth(c).catch(() => null) : null;
    const num = (v: string | undefined) => (v === undefined ? undefined : Number(v) || 0);
    return c.json(await leaderboard(ctx, { limit: num(c.req.query("limit")), offset: num(c.req.query("offset")), me: s?.creatorId ?? null }));
  });
  app.get("/v1/circles", async (c) => {
    const s = c.req.header("authorization") ? await auth(c).catch(() => null) : null;
    return c.json(await circles(ctx, { me: s?.creatorId ?? null }));
  });
  app.post("/v1/engagements", async (c) => {
    const s = await auth(c);
    return c.json(await logEngagement(ctx, s, await body(c)), 201);
  });
  app.get("/v1/engagements/me", async (c) => c.json(await myEngagements(ctx, await auth(c))));

  /* campaigns */
  app.get("/v1/campaigns", async (c) => c.json(await listCampaigns(ctx, { status: c.req.query("status"), difficulty: c.req.query("difficulty") })));
  app.get("/v1/campaigns/:slug", async (c) => c.json(await getCampaign(ctx, c.req.param("slug")!)));
  app.get("/v1/campaigns/:slug/leaderboard", async (c) => c.json(await campaignLeaderboard(ctx, c.req.param("slug")!)));
  app.post("/v1/campaigns", async (c) => {
    admin(c);
    return c.json(await createCampaign(ctx, await body(c)), 201);
  });

  /* access gates */
  app.get("/v1/gates", async (c) => c.json(await listGates(ctx)));
  app.get("/v1/gates/mine", async (c) => c.json(await myGateClaims(ctx, await auth(c))));
  app.get("/v1/gates/:id/check", async (c) => {
    const address = c.req.query("address");
    if (!address) throw new ApiError(400, "ADDRESS_REQUIRED", "the address parameter is required");
    return c.json(await checkGate(ctx, c.req.param("id")!, address));
  });
  app.post("/v1/gates/:id/claim", async (c) => {
    const s = await auth(c);
    return c.json(await claimGate(ctx, s, c.req.param("id")!, await body(c).catch(() => ({}))));
  });

  /* disputes */
  app.post("/v1/disputes", async (c) => {
    const s = await auth(c);
    return c.json(await openDispute(ctx, s, await body(c)), 201);
  });
  app.get("/v1/disputes", async (c) => c.json(await listMyDisputes(ctx, await auth(c))));
  app.get("/v1/disputes/:id", async (c) => c.json(await getDispute(ctx, c.req.param("id")!)));

  /* daily check-in */
  app.get("/v1/checkin/status", async (c) => c.json(await checkinStatus(ctx, await auth(c))));
  app.post("/v1/checkin", async (c) => {
    const s = await auth(c);
    return c.json(await doCheckin(ctx, s, await body(c)));
  });

  /* $RLO */
  app.get("/v1/rlo/ledger", async (c) => c.json(await ledger(ctx, await auth(c))));
  app.post("/v1/dev/faucet", async (c) => c.json(await faucet(ctx, await auth(c))));

  /* admin / ops */
  app.post("/v1/admin/snapshots/run", async (c) => {
    admin(c);
    const out = await maintainSnapshots(ctx, (m) => console.log(`[snapshots] ${m}`));
    return c.json({ syncedAt: out.slot.toISOString(), published: out.published, finalized: out.finalized });
  });
  app.post("/v1/admin/leaderboard/sync", async (c) => {
    admin(c);
    const slot = await syncLeaderboard(ctx, { force: true });
    return c.json({ syncedAt: slot.toISOString(), cutoffAt: ctx.now().toISOString() });
  });
  app.post("/v1/admin/worker/run", async (c) => {
    admin(c);
    const scored = await runWorkerOnce(ctx);
    await resolveOpenDisputes(ctx);
    return c.json({ processed: scored.length });
  });

  return app;
}
