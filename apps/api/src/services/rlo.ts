/**
 * In-app $RLO balance. With no chain connected (how RialFi runs today), $RLO is a balance kept in
 * rlo_ledger: the welcome grant and check-in rewards add to it, the submission fee, refresh fee and
 * appeal bond take from it. Spending locks the creator row so two requests cannot both spend the same $RLO.
 */
import { randomInt } from "node:crypto";
import { RLO_BALANCE, formatRlo, type SocialPlatform } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { one, tx, type Queryable } from "../db";
import { X_OAUTH } from "./identities";

export type RloSpend = "submission_fee" | "engagement_refresh_fee" | "dispute_bond";

/** True when $RLO is the in-app balance (no chain connected). */
export const balanceMode = (ctx: Ctx) => !ctx.chain.enabled;

export async function rloBalance(q: Queryable, creatorId: string): Promise<bigint> {
  const r = await one<{ b: string }>(q, "SELECT COALESCE(SUM(amount_atto),0)::text AS b FROM rlo_ledger WHERE creator_id=$1", [creatorId]);
  return BigInt(r?.b ?? "0");
}

/** The creator's active X account signed in with OAuth, if any. */
export async function activeX(q: Queryable, creatorId: string) {
  return one<{ platform: SocialPlatform; platform_user_id: string }>(
    q,
    `SELECT platform, platform_user_id FROM social_identities WHERE creator_id=$1 AND platform='x_manual' AND is_active AND proof_method='${X_OAUTH}' LIMIT 1`,
    [creatorId],
  );
}

/**
 * Takes `amount` from the creator's balance inside an open transaction. Throws 402 INSUFFICIENT_RLO
 * and writes nothing when the balance is short.
 */
export async function spendRlo(q: Queryable, creatorId: string, amount: bigint, type: RloSpend, submissionId: string | null) {
  if (amount <= 0n) return;
  await q.query("SELECT 1 FROM creators WHERE id=$1 FOR UPDATE", [creatorId]);
  const balance = await rloBalance(q, creatorId);
  if (balance < amount) {
    throw new ApiError(402, "INSUFFICIENT_RLO", `this needs ${formatRlo(amount)} $RLO and your balance is ${formatRlo(balance)} $RLO`, {
      needAtto: amount.toString(),
      balanceAtto: balance.toString(),
    });
  }
  await q.query("INSERT INTO rlo_ledger(creator_id, submission_id, tx_type, amount_atto) VALUES ($1,$2,$3,$4)", [creatorId, submissionId, type, (-amount).toString()]);
}

/**
 * The welcome grant: once per X account and once per wallet. Returns the amount granted (0 when this
 * X account or this wallet already had it). Safe to call repeatedly and concurrently.
 */
export async function grantWelcome(q: Queryable, creatorId: string, platform: SocialPlatform, platformUserId: string): Promise<bigint> {
  const amount = RLO_BALANCE.welcomeGrant;
  const row = await one(
    q,
    `INSERT INTO rlo_welcome_grants(platform, platform_user_id, creator_id, amount_atto) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING 1`,
    [platform, platformUserId, creatorId, amount.toString()],
  );
  if (!row) return 0n;
  await q.query("INSERT INTO rlo_ledger(creator_id, tx_type, amount_atto) VALUES ($1,'welcome_grant',$2)", [creatorId, amount.toString()]);
  return amount;
}

/** Grants the welcome $RLO to a creator who already has wallet + X (creators from before the grant existed). */
export async function ensureWelcome(ctx: Ctx, creatorId: string): Promise<bigint> {
  if (!balanceMode(ctx)) return 0n;
  if (await one(ctx.db, "SELECT 1 FROM rlo_welcome_grants WHERE creator_id=$1", [creatorId])) return 0n;
  const x = await activeX(ctx.db, creatorId);
  if (!x) return 0n;
  try {
    return await tx(ctx.db, (c) => grantWelcome(c, creatorId, x.platform, x.platform_user_id));
  } catch (e) {
    // A unique clash on creator_id means another request granted it first.
    if ((e as { code?: string }).code === "23505") return 0n;
    throw e;
  }
}

/** Draws today's check-in reward in whole $RLO. */
export const rollCheckinReward = () => BigInt(randomInt(RLO_BALANCE.checkinRewardMin, RLO_BALANCE.checkinRewardMax + 1)) * 10n ** 18n;

/**
 * Pays the daily check-in reward inside the check-in transaction: only with an X account signed in,
 * and once per X account per UTC day. Returns the amount paid (0 when not eligible).
 */
export async function payCheckinReward(q: Queryable, creatorId: string, day: string): Promise<bigint> {
  const x = await activeX(q, creatorId);
  if (!x) return 0n;
  const amount = rollCheckinReward();
  const row = await one(
    q,
    `INSERT INTO rlo_checkin_rewards(platform, platform_user_id, utc_day, creator_id, amount_atto) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING 1`,
    [x.platform, x.platform_user_id, day, creatorId, amount.toString()],
  );
  if (!row) return 0n;
  await q.query("UPDATE daily_checkins SET reward_atto=$3 WHERE creator_id=$1 AND utc_day=$2", [creatorId, day, amount.toString()]);
  await q.query("INSERT INTO rlo_ledger(creator_id, tx_type, amount_atto) VALUES ($1,'checkin_reward',$2)", [creatorId, amount.toString()]);
  return amount;
}
