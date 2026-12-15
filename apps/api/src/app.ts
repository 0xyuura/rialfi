import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { RLO_CONFIG, TIERS, type Hex } from "@rialfi/core";
import { ApiError, createEmbedder, defaultAdapters, type Ctx } from "./context.js";
import { ChainError, createChain } from "./chain.js";
import { createDb } from "./db.js";
import { createPanel } from "./evaluators/index.js";
import type { Config } from "./config.js";
import { createNonce, sessionFromHeader, verifyLogin, type Session } from "./services/auth.js";
import { assertPlatform, createChallenge, listIdentities, verifyIdentity } from "./services/identities.js";
import { checkinStatus, doCheckin } from "./services/checkin.js";
import { createSubmission, getSubmission, listMySubmissions, preflight, refreshEngagement } from "./services/submissions.js";
import { currentEpoch } from "./services/epochs.js";
import { closeEpoch, finalizeEpoch } from "./services/epoch-close.js";
import { campaignLeaderboard, createCampaign, epochLeaderboard, getCampaign, listCampaigns } from "./services/campaigns.js";
import { checkGate, claimGate, epochProof, faucet, ledger, listGates, me, myGateClaims, publicCreator, updateMe } from "./services/creators.js";
import { getDispute, listMyDisputes, openDispute, resolveOpenDisputes } from "./services/disputes.js";
import { runWorkerOnce } from "./services/worker.js";

export function createContext(cfg: Config, overrides: Partial<Ctx> = {}): Ctx {
  return {
    db: overrides.db ?? createDb(cfg.databaseUrl),
    cfg,
    chain: overrides.chain ?? createChain(cfg),
    panel: overrides.panel ?? createPanel(cfg),
    adapters: overrides.adapters ?? defaultAdapters(cfg),
    embed: overrides.embed ?? createEmbedder(),
    now: overrides.now ?? (() => new Date()),
  };
}

async function body<T = Record<string, unknown>>(c: Context): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "request body must be JSON");
  }
}

const intParam = (v: string | undefined, name: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new ApiError(400, "INVALID_PARAM", `${name} is not valid`);
  return n;
};

export function createApp(ctx: Ctx) {
  const app = new Hono();
  const auth = (c: Context): Promise<Session> => sessionFromHeader(ctx, c.req.header("authorization"));
  const admin = (c: Context) => {
    if (c.req.header("x-admin-token") !== ctx.cfg.adminToken) throw new ApiError(401, "ADMIN_ONLY", "admin token required");
  };

  app.use("*", cors({ origin: ctx.cfg.corsOrigin.split(","), allowHeaders: ["content-type", "authorization", "x-admin-token"], allowMethods: ["GET", "POST", "PATCH", "OPTIONS"] }));

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: { code: err.code, message: err.message, details: err.details ?? null } }, err.status as 400);
    if (err instanceof ChainError) return c.json({ error: { code: err.code, message: err.message, details: null } }, 502);
    console.error(err);
    return c.json({ error: { code: "INTERNAL", message: "terjadi kesalahan di server", details: null } }, 500);
  });
  app.notFound((c) => c.json({ error: { code: "NOT_FOUND", message: "no such endpoint", details: null } }, 404));

  app.get("/health", async (c) => {
    await ctx.db.query("SELECT 1");
    return c.json({ ok: true });
  });

  /** Public runtime config for the web app (modes, contracts, $RLO params). */
  app.get("/v1/config", (c) =>
    c.json({
      demoMode: ctx.cfg.demoMode,
      rloMode: ctx.chain.enabled ? "onchain" : ctx.cfg.allowSimulatedRlo ? "simulated" : "unavailable",
      panelMode: ctx.panel.mode,
      panelModels: [...ctx.panel.round1, ...ctx.panel.escalation].map((e) => ({ provider: e.provider, modelId: e.modelId })),
      faucet: ctx.cfg.faucetEnabled,
      chain: ctx.chain.deployment ? { ...ctx.chain.deployment, rpcUrl: ctx.cfg.rpcUrl } : null,
      rlo: Object.fromEntries(Object.entries(RLO_CONFIG).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])),
      tiers: TIERS.map((t) => ({ id: t.id, name: t.name, minScore: Number.isFinite(t.minScore) ? t.minScore : null, perks: t.perks })),
    }),
  );

  /* auth */
  app.post("/v1/auth/nonce", async (c) => c.json(await createNonce(ctx, String((await body(c)).address ?? ""))));
  app.post("/v1/auth/verify", async (c) => {
    const b = await body<{ address: string; nonce: string; signature: Hex }>(c);
    return c.json(await verifyLogin(ctx, b.address, b.nonce, b.signature));
  });

  /* identities */
  app.post("/v1/identities/challenge", async (c) => {
    const s = await auth(c);
    return c.json(await createChallenge(ctx, s, assertPlatform(String((await body(c)).platform))));
  });
  app.post("/v1/identities/verify", async (c) => {
    const s = await auth(c);
    const b = await body<{ platform: string; handle: string; proofUrl?: string; accessToken?: string; demo?: boolean }>(c);
    return c.json(await verifyIdentity(ctx, s, { ...b, platform: assertPlatform(b.platform) }));
  });
  app.get("/v1/identities", async (c) => c.json(await listIdentities(ctx, (await auth(c)).creatorId)));

  /* creators */
  app.get("/v1/creators/me", async (c) => c.json(await me(ctx, await auth(c))));
  app.patch("/v1/creators/me", async (c) => c.json(await updateMe(ctx, await auth(c), await body(c))));
  app.get("/v1/creators/:address", async (c) => c.json(await publicCreator(ctx, c.req.param("address")!)));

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

  /* epochs & leaderboards */
  app.get("/v1/epochs/current", async (c) => c.json(await currentEpoch(ctx)));
  app.get("/v1/leaderboard", async (c) => c.json(await epochLeaderboard(ctx)));
  app.get("/v1/epochs/:id/leaderboard", async (c) => c.json(await epochLeaderboard(ctx, intParam(c.req.param("id"), "epoch"))));
  app.get("/v1/epochs/:id/proof/:address", async (c) => c.json(await epochProof(ctx, intParam(c.req.param("id"), "epoch"), c.req.param("address")!)));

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
    if (!address) throw new ApiError(400, "ADDRESS_REQUIRED", "parameter address wajib");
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
  app.post("/v1/admin/epochs/:id/close", async (c) => {
    admin(c);
    const b = await body<{ force?: boolean }>(c).catch(() => ({}) as { force?: boolean });
    return c.json(await closeEpoch(ctx, intParam(c.req.param("id"), "epoch"), { force: Boolean(b.force) }));
  });
  app.post("/v1/admin/epochs/:id/finalize", async (c) => {
    admin(c);
    return c.json(await finalizeEpoch(ctx, intParam(c.req.param("id"), "epoch")));
  });
  app.post("/v1/admin/worker/run", async (c) => {
    admin(c);
    const scored = await runWorkerOnce(ctx);
    await resolveOpenDisputes(ctx);
    return c.json({ processed: scored.length });
  });

  return app;
}
