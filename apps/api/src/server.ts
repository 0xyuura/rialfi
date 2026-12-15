import { serve } from "@hono/node-server";
import { loadConfig } from "./config.js";
import { createApp, createContext } from "./app.js";
import { migrate } from "./scripts/migrate.js";
import { runWorkerOnce } from "./services/worker.js";
import { resolveOpenDisputes } from "./services/disputes.js";

const cfg = loadConfig();
const ctx = createContext(cfg);
await migrate(ctx.db);

const log = (m: string) => console.log(`[worker] ${m}`);
let busy = false;
const tick = async () => {
  if (busy) return;
  busy = true;
  try {
    await runWorkerOnce(ctx, log);
    await resolveOpenDisputes(ctx, log);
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
