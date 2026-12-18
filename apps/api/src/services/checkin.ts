import { verifyMessage } from "viem";
import {
  CONSISTENCY_POINTS,
  MILESTONE_COPY,
  RLO_BALANCE,
  RLO_CONFIG,
  applyCheckin,
  calendar7d,
  dayIndex,
  liveStreak,
  restDayAvailable,
  utcDay,
  addDays,
  type CheckinMode,
  type Hex,
  type StreakState,
} from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one, tx, type Queryable } from "../db";
import type { Session } from "./auth";
import { activeX, balanceMode, payCheckinReward } from "./rlo";

export const checkinMessage = (address: string, day: string) => `RialFi daily check-in\nWallet: ${address}\nUTC day: ${day}\n(Free: no transaction, no fee)`;

interface StreakRow {
  current_streak: number;
  best_streak: number;
  last_checkin_day: string | null;
  rest_day_used_at: string | null;
  free_submit_vouchers: number;
}

const toState = (r: StreakRow): StreakState => ({
  currentStreak: r.current_streak,
  bestStreak: r.best_streak,
  lastCheckinDay: r.last_checkin_day,
  restDayUsedAt: r.rest_day_used_at,
});

const STREAK_SQL = `SELECT current_streak, best_streak, to_char(last_checkin_day,'YYYY-MM-DD') AS last_checkin_day,
  to_char(rest_day_used_at,'YYYY-MM-DD') AS rest_day_used_at, free_submit_vouchers FROM creator_streaks WHERE creator_id=$1`;

async function streak(q: Queryable, creatorId: string, lock = false): Promise<StreakRow> {
  await q.query("INSERT INTO creator_streaks(creator_id) VALUES ($1) ON CONFLICT DO NOTHING", [creatorId]);
  return (await one<StreakRow>(q, STREAK_SQL + (lock ? " FOR UPDATE" : ""), [creatorId]))!;
}

export async function boostedToday(q: Queryable, creatorId: string, today: string) {
  return Boolean(await one(q, "SELECT 1 FROM daily_checkins WHERE creator_id=$1 AND utc_day=$2 AND mode='rlo_boosted'", [creatorId, today]));
}

export async function checkinStatus(ctx: Ctx, s: Session) {
  const today = utcDay(ctx.now());
  const r = await streak(ctx.db, s.creatorId);
  const since = await one<{ day: string }>(ctx.db, "SELECT to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS day FROM creators WHERE id=$1", [s.creatorId]);
  const hist = await many<{ day: string; mode: CheckinMode; used_rest_day: boolean; reward_atto: string }>(
    ctx.db,
    "SELECT to_char(utc_day,'YYYY-MM-DD') AS day, mode, used_rest_day, reward_atto::text AS reward_atto FROM daily_checkins WHERE creator_id=$1 AND utc_day >= $2 ORDER BY utc_day",
    [s.creatorId, addDays(today, -6)],
  );
  const todayRow = hist.find((h) => h.day === today);
  const boosted = todayRow?.mode === "rlo_boosted";
  const points = balanceMode(ctx);
  return {
    checkedInToday: Boolean(todayRow),
    todayMode: todayRow?.mode ?? null,
    currentStreak: liveStreak(toState(r), today),
    bestStreak: r.best_streak,
    restDayAvailable: restDayAvailable(toState(r), today),
    todayDiscountPct: boosted ? Number(RLO_CONFIG.boostedDiscountBps) / 100 : 0,
    // With the in-app balance every submission pays the flat fee: no vouchers.
    freeSubmitVouchers: points ? 0 : r.free_submit_vouchers,
    reward: {
      enabled: points,
      /** Check-in rewards need wallet + X. */
      eligible: points && Boolean(await activeX(ctx.db, s.creatorId)),
      minRlo: RLO_BALANCE.checkinRewardMin,
      maxRlo: RLO_BALANCE.checkinRewardMax,
      todayAtto: todayRow?.reward_atto ?? "0",
    },
    calendar7d: calendar7d(hist.map((h) => ({ day: h.day, mode: h.mode, usedRestDay: h.used_rest_day })), today, r.rest_day_used_at, since?.day),
    utcDay: today,
    utcDayIndex: dayIndex(today),
    signMessage: checkinMessage(s.address, today),
    boostedStakeAtto: RLO_CONFIG.checkinStake.toString(),
  };
}

/** Applies a check-in inside an open transaction. Returns null if already checked in today. */
export async function applyCheckinTx(q: Queryable, creatorId: string, today: string, mode: CheckinMode, amountAtto: bigint, txHash: Hex | null, opts: { balance?: boolean } = {}) {
  const r = await streak(q, creatorId, true);
  let out;
  try {
    out = applyCheckin(toState(r), today, mode);
  } catch (e) {
    if ((e as Error).message === "ALREADY_CHECKED_IN") return null;
    throw e;
  }
  // With the in-app balance the weekly milestone has no stake to return and no voucher to give.
  if (opts.balance) out = { ...out, milestones: out.milestones.filter((m) => m !== "weekly_refund_voucher") };
  const vouchersAdded = out.milestones.includes("weekly_refund_voucher") ? 1 : 0;
  await q.query(
    `INSERT INTO daily_checkins(creator_id, utc_day, mode, streak_day_count, rlo_amount_atto, onchain_tx_hash, used_rest_day, consistency_points)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [creatorId, today, mode, out.next.currentStreak, amountAtto.toString(), txHash, out.usedRestDay, out.consistencyPoints],
  );
  await q.query(
    `UPDATE creator_streaks SET current_streak=$2, best_streak=$3, last_checkin_day=$4, rest_day_used_at=$5,
       rest_day_available=$6, free_submit_vouchers=free_submit_vouchers+$7, updated_at=NOW() WHERE creator_id=$1`,
    [creatorId, out.next.currentStreak, out.next.bestStreak, today, out.next.restDayUsedAt, restDayAvailable(out.next, addDays(today, 1)), vouchersAdded],
  );
  if (amountAtto > 0n) {
    await q.query("INSERT INTO rlo_ledger(creator_id, tx_type, amount_atto, onchain_tx_hash) VALUES ($1,'checkin_deposit',$2,$3)", [creatorId, (-amountAtto).toString(), txHash]);
  }
  // The day's first check-in (signed or through a submission) pays the $RLO reward.
  const rewardAtto = opts.balance ? await payCheckinReward(q, creatorId, today) : 0n;
  return { ...out, rewardAtto };
}

export async function doCheckin(ctx: Ctx, s: Session, body: { mode: CheckinMode; signature?: Hex; txHash?: Hex }) {
  const today = utcDay(ctx.now());
  let amount = 0n;
  let txHash: Hex | null = null;

  if (body.mode === "free_sig") {
    if (!body.signature) throw new ApiError(400, "SIGNATURE_REQUIRED", "sign the check-in message first");
    const ok = await verifyMessage({ address: s.address, message: checkinMessage(s.address, today), signature: body.signature }).catch(() => false);
    if (!ok) throw new ApiError(401, "BAD_SIGNATURE", "check-in signature is not valid");
  } else if (body.mode === "rlo_boosted") {
    if (balanceMode(ctx)) throw new ApiError(400, "BOOSTED_OFF", "boosted check-in needs a chain connection; the daily check-in is free and pays $RLO");
    if (ctx.chain.enabled) {
      if (!body.txHash) throw new ApiError(400, "TX_REQUIRED", "send the $RLO check-in transaction first");
      const v = await ctx.chain.verifyBoostedCheckIn(body.txHash, s.address, dayIndex(today)).catch((e) => {
        throw new ApiError(422, "TX_INVALID", (e as Error).message);
      });
      amount = v.amount;
      txHash = body.txHash;
    } else if (ctx.cfg.allowSimulatedRlo) {
      amount = RLO_CONFIG.checkinStake;
    } else throw new ApiError(503, "CHAIN_UNAVAILABLE", "$RLO check-in needs a chain connection");
  } else throw new ApiError(400, "INVALID_MODE", "unknown check-in mode");

  return tx(ctx.db, async (c) => {
    const existing = await one<{ mode: CheckinMode; streak_day_count: number }>(c, "SELECT mode, streak_day_count FROM daily_checkins WHERE creator_id=$1 AND utc_day=$2 FOR UPDATE", [s.creatorId, today]);
    if (existing) {
      // Same-day upgrade free/auto → boosted keeps the streak and unlocks the discount + shield.
      if (body.mode === "rlo_boosted" && existing.mode !== "rlo_boosted") {
        await c.query("UPDATE daily_checkins SET mode='rlo_boosted', rlo_amount_atto=$3, onchain_tx_hash=$4, consistency_points=$5 WHERE creator_id=$1 AND utc_day=$2", [
          s.creatorId,
          today,
          amount.toString(),
          txHash,
          CONSISTENCY_POINTS.rlo_boosted,
        ]);
        if (amount > 0n) await c.query("INSERT INTO rlo_ledger(creator_id, tx_type, amount_atto, onchain_tx_hash) VALUES ($1,'checkin_deposit',$2,$3)", [s.creatorId, (-amount).toString(), txHash]);
        return { utcDay: today, streakDayCount: existing.streak_day_count, consistencyPoints: CONSISTENCY_POINTS.rlo_boosted, milestoneUnlocked: null, milestones: [], rewardAtto: "0", upgraded: true };
      }
      throw new ApiError(409, "ALREADY_CHECKED_IN", "you already checked in today");
    }
    const out = await applyCheckinTx(c, s.creatorId, today, body.mode, amount, txHash, { balance: balanceMode(ctx) });
    if (!out) throw new ApiError(409, "ALREADY_CHECKED_IN", "you already checked in today");
    return {
      utcDay: today,
      streakDayCount: out.next.currentStreak,
      consistencyPoints: out.consistencyPoints,
      milestoneUnlocked: out.milestones.length ? MILESTONE_COPY[out.milestones[out.milestones.length - 1]!] : null,
      milestones: out.milestones,
      rewardAtto: out.rewardAtto.toString(),
      upgraded: false,
    };
  });
}
