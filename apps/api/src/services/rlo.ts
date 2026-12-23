/**
 * The $RLO economy: a 500 $RLO welcome grant (wallet + X), a 1-10 $RLO daily check-in reward and a
 * 120 $RLO fee per post. It runs in one of two ways:
 *  - on chain (RPC_URL, SCORER_PRIVATE_KEY and a deployment set): $RLO is the ERC-20 token. Grants and
 *    rewards are queued in rlo_payouts and sent from the treasury key; fees are transfers the creator
 *    sends from their wallet to the treasury, checked from the receipt and usable once.
 *  - in-app (no chain): $RLO is a balance kept in rlo_ledger. Spending locks the creator row so two
 *    requests cannot both spend the same $RLO.
 * rlo_ledger records every movement in both modes; on chain the wallet balance is what counts.
 */
import { randomInt } from "node:crypto";
import { RLO_BALANCE, formatRlo, type Hex, type SocialPlatform } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { one, many, tx, type Queryable } from "../db";
import { X_OAUTH } from "./identities";

export type RloSpend = "submission_fee" | "engagement_refresh_fee" | "dispute_bond";

/** True when $RLO lives on chain (the ERC-20 token), false for the in-app balance. */
export const onchainRlo = (ctx: Ctx) => ctx.chain.enabled;

/** The creator's spendable $RLO: the wallet's token balance on chain, the ledger sum in-app. */
export async function spendableRlo(ctx: Ctx, creatorId: string, address: Hex): Promise<bigint> {
  if (!onchainRlo(ctx)) return rloBalance(ctx.db, creatorId);
  return ctx.chain.rloBalanceOf(address).catch(() => {
    throw new ApiError(503, "CHAIN_UNAVAILABLE", "could not read your $RLO balance from the network, try again in a moment");
  });
}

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
export async function grantWelcome(q: Queryable, creatorId: string, platform: SocialPlatform, platformUserId: string, onchain: boolean): Promise<bigint> {
  const amount = RLO_BALANCE.welcomeGrant;
  const row = await one(
    q,
    // Kept by X account and by wallet address, so deleting the account and signing up again grants nothing.
    `INSERT INTO rlo_welcome_grants(platform, platform_user_id, creator_id, amount_atto, rialo_address)
     SELECT $1,$2,$3,$4, rialo_address FROM creators WHERE id=$3 ON CONFLICT DO NOTHING RETURNING 1`,
    [platform, platformUserId, creatorId, amount.toString()],
  );
  if (!row) return 0n;
  await credit(q, creatorId, amount, "welcome_grant", onchain);
  return amount;
}

/** Grants the welcome $RLO to a creator who already has wallet + X (creators from before the grant existed). */
export async function ensureWelcome(ctx: Ctx, creatorId: string): Promise<bigint> {
  if (onchainRlo(ctx)) await tx(ctx.db, (c) => carryInApp(c, creatorId));
  if (await one(ctx.db, "SELECT 1 FROM rlo_welcome_grants g JOIN creators c ON c.id=$1 WHERE g.creator_id=$1 OR g.rialo_address=c.rialo_address", [creatorId])) return 0n;
  const x = await activeX(ctx.db, creatorId);
  if (!x) return 0n;
  try {
    return await tx(ctx.db, (c) => grantWelcome(c, creatorId, x.platform, x.platform_user_id, onchainRlo(ctx)));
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
export async function payCheckinReward(q: Queryable, creatorId: string, day: string, onchain: boolean): Promise<bigint> {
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
  await credit(q, creatorId, amount, "checkin_reward", onchain);
  return amount;
}

/** Records $RLO the creator earns; on chain it is also queued to be sent to their wallet. */
async function credit(q: Queryable, creatorId: string, amount: bigint, reason: "welcome_grant" | "checkin_reward", onchain: boolean) {
  if (onchain) await carryInApp(q, creatorId);
  const led = await one<{ id: string }>(q, "INSERT INTO rlo_ledger(creator_id, tx_type, amount_atto) VALUES ($1,$2,$3) RETURNING id", [creatorId, reason, amount.toString()]);
  if (onchain) await q.query("INSERT INTO rlo_payouts(creator_id, ledger_id, amount_atto, reason) VALUES ($1,$2,$3,$4)", [creatorId, led!.id, amount.toString(), reason]);
}

/**
 * $RLO a creator earned while RialFi ran without a chain is sent to their wallet once, the first time
 * the chain mode touches them. Must run before any on-chain ledger row for this creator.
 */
export async function carryInApp(q: Queryable, creatorId: string) {
  const row = await one<{ amount_atto: string }>(
    q,
    `INSERT INTO rlo_chain_carry(creator_id, amount_atto)
     SELECT $1, GREATEST(COALESCE(SUM(amount_atto),0),0) FROM rlo_ledger WHERE creator_id=$1
     ON CONFLICT DO NOTHING RETURNING amount_atto::text`,
    [creatorId],
  );
  if (row && BigInt(row.amount_atto) > 0n) {
    await q.query("INSERT INTO rlo_payouts(creator_id, amount_atto, reason) VALUES ($1,$2,'balance_carry')", [creatorId, row.amount_atto]);
  }
}

/**
 * On chain, before the database transaction: checks that `txHash` is a transfer of at least `amount`
 * $RLO from the creator's wallet to the treasury, and that it has not paid for anything yet.
 * Without a hash, answers 402 FEE_REQUIRED with what to send.
 */
export async function verifyRloPayment(ctx: Ctx, address: Hex, txHash: Hex | undefined, amount: bigint, what: string): Promise<Hex> {
  const treasury = ctx.chain.treasury!;
  if (!txHash) {
    throw new ApiError(402, "FEE_REQUIRED", `send the ${formatRlo(amount)} $RLO ${what} from your wallet first`, {
      feeAtto: amount.toString(),
      treasury,
      token: ctx.chain.deployment!.RloToken,
      chainId: ctx.chain.deployment!.chainId,
    });
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new ApiError(400, "BAD_TX", "that is not a transaction hash");
  if (await one(ctx.db, "SELECT 1 FROM rlo_spent_txs WHERE tx_hash=$1", [txHash.toLowerCase()])) {
    throw new ApiError(409, "TX_USED", "this $RLO transfer already paid for something else");
  }
  await ctx.chain.verifyRloTransfer(txHash, address, treasury, amount).catch((e) => {
    throw new ApiError(422, "FEE_INVALID", (e as Error).message);
  });
  return txHash;
}

/**
 * Charges a fee inside an open transaction. On chain it consumes the transfer checked by
 * verifyRloPayment (once only); in-app it takes the amount from the balance.
 */
export async function chargeRlo(q: Queryable, creatorId: string, amount: bigint, type: RloSpend, submissionId: string | null, paidTx: Hex | null) {
  if (amount <= 0n) return;
  if (!paidTx) return spendRlo(q, creatorId, amount, type, submissionId);
  await carryInApp(q, creatorId);
  const fresh = await one(q, "INSERT INTO rlo_spent_txs(tx_hash, creator_id, purpose, amount_atto) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING 1", [
    paidTx.toLowerCase(),
    creatorId,
    type,
    amount.toString(),
  ]);
  if (!fresh) throw new ApiError(409, "TX_USED", "this $RLO transfer already paid for something else");
  await q.query("INSERT INTO rlo_ledger(creator_id, submission_id, tx_type, amount_atto, onchain_tx_hash) VALUES ($1,$2,$3,$4,$5)", [
    creatorId,
    submissionId,
    type,
    (-amount).toString(),
    paidTx.toLowerCase(),
  ]);
}

/** $RLO queued for the creator's wallet that has not landed yet. */
export async function pendingPayouts(q: Queryable, creatorId: string): Promise<bigint> {
  const r = await one<{ s: string }>(q, "SELECT COALESCE(SUM(amount_atto),0)::text AS s FROM rlo_payouts WHERE creator_id=$1 AND status IN ('pending','sending')", [creatorId]);
  return BigInt(r?.s ?? "0");
}

const PAYOUT_LOCK = 72_461_001;
const MAX_ATTEMPTS = 6;
/** How long a broadcast payout may go without a receipt before it is rebroadcast or re-signed. */
const REBROADCAST_MS = 2 * 60_000;

/**
 * Sends queued grants and rewards from the treasury, one transfer at a time so nonces never clash.
 * A row is marked 'sending' before broadcast and its hash stored right after, so a crash can never
 * send it twice: the next pass settles 'sending' rows from their receipt instead of resending.
 */
export async function processPayouts(ctx: Ctx, log: (m: string) => void = () => {}, limit = 5, waitMs = 60_000) {
  if (!onchainRlo(ctx)) return 0;
  const c = await ctx.db.connect();
  let sent = 0;
  try {
    const lock = await one<{ ok: boolean }>(c, "SELECT pg_try_advisory_lock($1) AS ok", [PAYOUT_LOCK]);
    if (!lock?.ok) return 0;
    try {
      // 1. Settle transfers from an earlier pass. Each one was signed and stored before it was
      //    broadcast, so it is only ever rebroadcast as the same transaction, never re-signed while
      //    its nonce is still free: a slow transfer cannot be paid twice.
      const open = await many<{ id: string; tx_hash: string | null; tx_nonce: string | null; raw_tx: string | null; attempted_at: Date | null }>(
        c,
        "SELECT id, tx_hash, tx_nonce::text, raw_tx, attempted_at FROM rlo_payouts WHERE status='sending' ORDER BY tx_nonce NULLS FIRST",
      );
      let confirmed: number | null = null;
      for (const p of open) {
        const age = p.attempted_at ? Date.now() - p.attempted_at.getTime() : Infinity;
        const reset = (why: string) =>
          c.query("UPDATE rlo_payouts SET status='pending', tx_hash=NULL, tx_nonce=NULL, raw_tx=NULL, last_error=$2 WHERE id=$1", [p.id, why]);
        if (!p.tx_hash) {
          // Marked but never signed: nothing reached the network.
          if (age > REBROADCAST_MS) await reset("interrupted before sending");
          continue;
        }
        const st = await ctx.chain.txStatus(p.tx_hash as Hex);
        if (st === "success") {
          await c.query("UPDATE rlo_payouts SET status='sent', sent_at=NOW(), raw_tx=NULL, last_error=NULL WHERE id=$1", [p.id]);
          continue;
        }
        if (st === "reverted") {
          await reset("reverted");
          continue;
        }
        if (age < REBROADCAST_MS) continue;
        if (p.tx_nonce == null || !p.raw_tx) {
          // Sent by an older build that kept no raw transaction: never guess, leave it for a person.
          await c.query("UPDATE rlo_payouts SET status='failed', last_error=$2 WHERE id=$1", [p.id, `no receipt for ${p.tx_hash}; check it on the explorer`]);
          continue;
        }
        confirmed ??= await ctx.chain.confirmedNonce();
        if (confirmed > Number(p.tx_nonce)) {
          // Its nonce is used, so this exact transaction can no longer land. Ask once more in case
          // the node answering was behind, then send it again as a new transfer.
          if ((await ctx.chain.txStatus(p.tx_hash as Hex)) === "success") {
            await c.query("UPDATE rlo_payouts SET status='sent', sent_at=NOW(), raw_tx=NULL, last_error=NULL WHERE id=$1", [p.id]);
          } else await reset("replaced on chain");
          continue;
        }
        try {
          await ctx.chain.broadcastRaw(p.raw_tx as Hex);
          await c.query("UPDATE rlo_payouts SET attempted_at=NOW(), last_error=NULL WHERE id=$1", [p.id]);
        } catch (e) {
          const msg = (e as Error).message.slice(0, 300);
          await c.query("UPDATE rlo_payouts SET attempted_at=NOW(), last_error=$2 WHERE id=$1", [p.id, msg]);
          log(`payout ${p.id} rebroadcast failed: ${msg}`);
        }
      }
      // 2. Send what is queued, oldest first: sign, store, then broadcast.
      const due = await many<{ id: string; amount_atto: string; rialo_address: Hex; attempts: number }>(
        c,
        `SELECT p.id, p.amount_atto::text, c.rialo_address, p.attempts FROM rlo_payouts p JOIN creators c ON c.id=p.creator_id
         WHERE p.status='pending' AND (p.attempted_at IS NULL OR p.attempted_at < NOW() - (INTERVAL '30 seconds' * POWER(2, LEAST(p.attempts, 6))))
         ORDER BY p.created_at LIMIT $1`,
        [limit],
      );
      for (const p of due) {
        await c.query(
          "UPDATE rlo_payouts SET status='sending', attempts=attempts+1, attempted_at=NOW(), to_address=$2, tx_hash=NULL, tx_nonce=NULL, raw_tx=NULL WHERE id=$1",
          [p.id, p.rialo_address],
        );
        let signed: { hash: Hex; raw: Hex; nonce: number };
        try {
          signed = await ctx.chain.signRloPayment(p.rialo_address, BigInt(p.amount_atto));
        } catch (e) {
          // Nothing was sent: queue it again (or give up after MAX_ATTEMPTS).
          const msg = (e as Error).message.slice(0, 300);
          await c.query("UPDATE rlo_payouts SET status=$2, last_error=$3 WHERE id=$1", [p.id, p.attempts + 1 >= MAX_ATTEMPTS ? "failed" : "pending", msg]);
          log(`payout ${p.id} failed: ${msg}`);
          break; // the treasury may be out of gas or the network down: try again next pass
        }
        await c.query("UPDATE rlo_payouts SET tx_hash=$2, tx_nonce=$3, raw_tx=$4 WHERE id=$1", [p.id, signed.hash, signed.nonce, signed.raw]);
        try {
          await ctx.chain.broadcastRaw(signed.raw);
        } catch (e) {
          // Possibly not sent. It stays 'sending': the next pass rebroadcasts the same transaction,
          // or re-signs once its nonce has gone to something else.
          const msg = (e as Error).message.slice(0, 300);
          await c.query("UPDATE rlo_payouts SET last_error=$2 WHERE id=$1", [p.id, msg]);
          log(`payout ${p.id} broadcast failed: ${msg}`);
          break;
        }
        const st = await ctx.chain.waitTx(signed.hash, waitMs);
        if (st === "success") {
          await c.query("UPDATE rlo_payouts SET status='sent', sent_at=NOW(), raw_tx=NULL, last_error=NULL WHERE id=$1", [p.id]);
          sent++;
          log(`payout ${p.id}: ${formatRlo(BigInt(p.amount_atto))} $RLO -> ${p.rialo_address}`);
        } else if (st === "reverted") {
          await c.query(
            "UPDATE rlo_payouts SET status=$2, tx_hash=NULL, tx_nonce=NULL, raw_tx=NULL, last_error='reverted' WHERE id=$1",
            [p.id, p.attempts + 1 >= MAX_ATTEMPTS ? "failed" : "pending"],
          );
          log(`payout ${p.id} reverted`);
          break;
        } else break; // not mined yet: the next pass settles it
      }
    } finally {
      await c.query("SELECT pg_advisory_unlock($1)", [PAYOUT_LOCK]);
    }
  } finally {
    c.release();
  }
  return sent;
}
