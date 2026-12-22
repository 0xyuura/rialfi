import { serve } from "@hono/node-server";
import { loadConfig } from "./config";
import { createApp, createContext } from "./app";
import { migrate } from "./scripts/migrate";
import { runWorkerOnce } from "./services/worker";
import { rotateCampaigns } from "./services/rotation";
import { resolveOpenDisputes } from "./services/disputes";
import { processPayouts } from "./services/rlo";
import { maintainSnapshots } from "./services/snapshots";
import { refreshStaleWalletReputations } from "./services/wallet-rep";

const cfg = loadConfig();
const ctx = createContext(cfg);
await migrate(ctx.db);

const log = (m: string) => console.log(`[worker] ${m}`);
let busy = false;
const tick = async () => {
  if (busy) return;
  busy = true;
  try {
    const turn = await rotateCampaigns(ctx);
    if (turn.opened.length) log(`campaigns: closed ${turn.closed.join(", ") || "none"}, opened ${turn.opened.join(", ")}`);
    await processPayouts(ctx, log);
    await runWorkerOnce(ctx, log);
    await resolveOpenDisputes(ctx, log);
    await maintainSnapshots(ctx, log);
    await refreshStaleWalletReputations(ctx, 5, log);
  } catch (e) {
    log(`tick failed: ${(e as Error).message}`);
  } finally {
    busy = false;
  }
};
if (process.env.DISABLE_WORKER !== "1") setInterval(tick, cfg.workerIntervalMs);

serve({ fetch: createApp(ctx).fetch, port: cfg.port }, (info) => {
  console.log(`RialFi API on http://localhost:${info.port}`);
  console.log(`  panel=${ctx.panel.mode} rlo=${ctx.chain.enabled ? "onchain" : cfg.allowSimulatedRlo ? "simulated" : "unavailable"} demo=${cfg.demoMode}`);
});
