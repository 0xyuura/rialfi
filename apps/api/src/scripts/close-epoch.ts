/**
 * Ops CLI: close (aggregate + propose root) or finalize an epoch.
 *   pnpm --filter @rialfi/api epoch:close [epochId] [--force]
 *   pnpm --filter @rialfi/api epoch:close <epochId> --finalize
 */
import { loadConfig } from "../config";
import { createContext } from "../app";
import { closeEpoch, finalizeEpoch } from "../services/epoch-close";
import { epochIdAt } from "../services/epochs";

const cfg = { ...loadConfig(), allowHeuristicPanel: true };
const ctx = createContext(cfg);
const args = process.argv.slice(2);
const idArg = args.find((a) => /^\d+$/.test(a));
const epochId = idArg ? Number(idArg) : epochIdAt(ctx, ctx.now()) - 1;

try {
  const out = args.includes("--finalize") ? await finalizeEpoch(ctx, epochId) : await closeEpoch(ctx, epochId, { force: args.includes("--force") });
  console.log(JSON.stringify(out, null, 2));
} finally {
  await ctx.db.end();
}
