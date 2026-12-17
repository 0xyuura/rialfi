import { SCORING } from "@rialfi/core";
import type { Ctx } from "../context";
import { one, type Queryable } from "../db";

const EPOCH_MS = SCORING.epochDays * 86_400_000;

export function epochIdAt(ctx: { cfg: { epochGenesis: Date } }, at: Date): number {
  return Math.max(1, Math.floor((at.getTime() - ctx.cfg.epochGenesis.getTime()) / EPOCH_MS) + 1);
}

export function epochBounds(ctx: Ctx, epochId: number) {
  const startsAt = new Date(ctx.cfg.epochGenesis.getTime() + (epochId - 1) * EPOCH_MS);
  return { startsAt, endsAt: new Date(startsAt.getTime() + EPOCH_MS) };
}

/** Bi-weekly epochs are derived from EPOCH_GENESIS and materialised lazily. */
export async function ensureEpoch(ctx: Ctx, q: Queryable, epochId: number) {
  const { startsAt, endsAt } = epochBounds(ctx, epochId);
  await q.query("INSERT INTO epochs(epoch_id, starts_at, ends_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [epochId, startsAt, endsAt]);
  return { epochId, startsAt, endsAt };
}

export async function currentEpoch(ctx: Ctx) {
  const id = epochIdAt(ctx, ctx.now());
  const e = await ensureEpoch(ctx, ctx.db, id);
  const stats = await one<{ total: number; creators: number }>(
    ctx.db,
    "SELECT COUNT(*)::int AS total, COUNT(DISTINCT creator_id)::int AS creators FROM submissions WHERE epoch_id=$1 AND status IN ('scored','finalized','evaluating','escalated','gate_failed')",
    [id],
  );
  return { epochId: id, startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(), totalSubmissions: stats?.total ?? 0, activeCreators: stats?.creators ?? 0 };
}
