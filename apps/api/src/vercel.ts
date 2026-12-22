/**
 * Serverless entry for Vercel: the Next.js app mounts this under /api (apps/web/src/app/api/[[...path]]/route.ts).
 * A hosted demo has no local chain, so unless the environment says otherwise it runs with demo snapshots,
 * the offline judges and a simulated $RLO ledger. Each of those is overridable with its env var.
 * There is no background interval here: `kick()` runs one worker pass after each response, and the
 * worker claims rows with SKIP LOCKED, so parallel function instances never score a post twice.
 * Migrations run at build time (`pnpm db:migrate` in apps/web/vercel.json), not here.
 */
import { randomBytes } from "node:crypto";
import { createApp, createContext } from "./app";
import { loadConfig } from "./config";
import type { Ctx } from "./context";
import { resolveOpenDisputes } from "./services/disputes";
import { maintainSnapshots } from "./services/snapshots";
import { runWorkerOnce } from "./services/worker";
import { rotateCampaigns } from "./services/rotation";
import { processPayouts } from "./services/rlo";
import { refreshStaleWalletReputations } from "./services/wallet-rep";

const DEMO_DEFAULTS = { DEMO_MODE: "1", ALLOW_HEURISTIC_PANEL: "1", ALLOW_SIMULATED_RLO: "1", API_PATH_PREFIX: "/api" };

type Booted = { ctx: Ctx; app: ReturnType<typeof createApp> };
let booted: Promise<Booted> | null = null;

/** A secret kept in the database, created on first use, for deployments that did not set one. */
async function storedSecret(ctx: Ctx, name: string): Promise<string> {
  await ctx.db.query("INSERT INTO app_secrets (name, value) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING", [name, randomBytes(32).toString("hex")]);
  const r = await ctx.db.query("SELECT value FROM app_secrets WHERE name = $1", [name]);
  return r.rows[0].value as string;
}

async function boot(): Promise<Booted> {
  const cfg = loadConfig({ ...DEMO_DEFAULTS, ...process.env });
  const ctx = createContext(cfg);
  if (!process.env.JWT_SECRET) cfg.jwtSecret = await storedSecret(ctx, "jwt_secret");
  if (!process.env.ADMIN_TOKEN) cfg.adminToken = await storedSecret(ctx, "admin_token");
  return { ctx, app: createApp(ctx) };
}

function ready() {
  booted ??= boot().catch((e) => {
    booted = null; // retry on the next request instead of caching the failure
    throw e;
  });
  return booted;
}

export async function handle(req: Request): Promise<Response> {
  const { app } = await ready();
  return app.fetch(req);
}

let busy = false;
/** One worker pass: sends queued $RLO, scores due submissions, settles finished appeals and publishes/finalizes snapshots. Safe to call often. */
export async function kick(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const { ctx } = await ready();
    // A campaign that closed is archived and the next topic opens in its place.
    const turn = await rotateCampaigns(ctx);
    if (turn.opened.length) console.log(`[campaigns] closed ${turn.closed.join(", ") || "none"}, opened ${turn.opened.join(", ")}`);
    await processPayouts(ctx, (m) => console.log(`[rlo] ${m}`));
    await runWorkerOnce(ctx);
    await resolveOpenDisputes(ctx);
    await maintainSnapshots(ctx, (m) => console.log(`[snapshot] ${m}`));
    // After 00:00 UTC each wallet's on-chain score is read again, a few wallets per pass.
    await refreshStaleWalletReputations(ctx, 5, (m) => console.log(`[wallet] ${m}`));
  } catch (e) {
    console.error(`[worker] ${(e as Error).message}`);
  } finally {
    busy = false;
  }
}
