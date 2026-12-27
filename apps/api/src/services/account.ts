import { randomBytes } from "node:crypto";
import { verifyMessage } from "viem";
import type { Hex } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one, tx } from "../db";
import type { Session } from "./auth";
import { X_OAUTH } from "./identities";
import { onchainRlo, pendingPayouts, rloBalance } from "./rlo";
import { COUNTED } from "./snapshots";

/**
 * Deleting an account.
 *
 * The session alone is not enough: the wallet must sign a plain-language request that names this site,
 * the wallet and what goes, with a single-use nonce that expires in 10 minutes. A copied session cookie
 * cannot delete anyone, and a deletion signature is useless anywhere else (its nonce is marked for
 * deletion only, so it cannot sign anyone in either).
 *
 * What goes: the profile, the linked X account, uploaded pictures, every submission and its scores, points,
 * check-ins, streaks, sign-in sessions, wallet reputation and the in-app $RLO ledger. The account leaves the
 * leaderboard at once.
 *
 * What stays, without a link to the account (db/migrations/022_account_deletion.sql): the records that keep
 * one person from collecting twice. The welcome grant stays claimed for that X account and that wallet, the
 * day's check-in reward stays claimed, spent payment transactions stay spent, and the X account's 30-day
 * wallet wait counts the deletion as a move. Anything on chain (tokens in the wallet, past transfers) is
 * outside RialFi and stays where it is.
 */

const TTL_MS = 10 * 60_000;
const PURPOSE = "delete_account";

export const deletionHeadline = (host: string) => `${host} asks you to delete your RialFi account.`;

/** What deleting would remove, in real figures, for the confirmation dialog. */
export async function deletionSummary(ctx: Ctx, s: Session) {
  const [posts, x] = await Promise.all([
    one<{ n: number; points: string }>(
      ctx.db,
      `SELECT COUNT(*)::int AS n, COALESCE(SUM(final_points) FILTER (WHERE status IN ${COUNTED}),0)::text AS points FROM submissions WHERE creator_id=$1`,
      [s.creatorId],
    ),
    one<{ handle: string }>(ctx.db, "SELECT handle FROM social_identities WHERE creator_id=$1 AND is_active AND platform='x_manual' LIMIT 1", [s.creatorId]),
  ]);
  const onchain = onchainRlo(ctx);
  return {
    address: s.address,
    xHandle: x?.handle ?? null,
    posts: posts?.n ?? 0,
    points: Number(posts?.points ?? 0),
    rloMode: onchain ? "onchain" : "balance",
    // In-app mode the balance lives in RialFi's ledger and goes with the account. On chain it is in the
    // wallet and stays; only payouts that have not been sent yet are cancelled.
    rloLostAtto: (onchain ? await pendingPayouts(ctx.db, s.creatorId) : await rloBalance(ctx.db, s.creatorId)).toString(),
  };
}

/** Starts a deletion: the message the wallet signs. */
export async function startDeletion(ctx: Ctx, s: Session, site: string) {
  const now = ctx.now();
  const recent = await one<{ n: number }>(ctx.db, "SELECT COUNT(*)::int AS n FROM auth_nonces WHERE rialo_address=$1 AND created_at > $2", [s.address, new Date(now.getTime() - TTL_MS)]);
  if ((recent?.n ?? 0) >= 10) throw new ApiError(429, "TOO_MANY_REQUESTS", "too many requests for this wallet, wait a few minutes");

  const url = new URL(site);
  const nonce = randomBytes(16).toString("hex");
  const expiresAt = new Date(now.getTime() + TTL_MS);
  const message = [
    deletionHeadline(url.host),
    "",
    `Wallet: ${s.address}`,
    "",
    "This deletes my RialFi profile, linked X account, scored posts, points, check-ins and in-app $RLO balance. It cannot be undone.",
    "",
    "This request does not trigger a transaction or cost any fees.",
    "",
    `URI: ${url.origin}`,
    `Nonce: ${nonce}`,
    `Issued At: ${now.toISOString()}`,
    `Expiration Time: ${expiresAt.toISOString()}`,
  ].join("\n");
  await ctx.db.query("INSERT INTO auth_nonces(nonce, rialo_address, message, expires_at, domain, created_at, purpose) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
    nonce,
    s.address,
    message,
    expiresAt,
    url.host,
    now,
    PURPOSE,
  ]);
  return { nonce, message, domain: url.host, expiresAt: expiresAt.toISOString(), summary: await deletionSummary(ctx, s) };
}

/** Deletes the account once the wallet's signature over the request checks out. */
export async function confirmDeletion(ctx: Ctx, s: Session, nonce: string, signature: Hex, site: string) {
  if (typeof signature !== "string" || !/^0x[0-9a-fA-F]+$/.test(signature)) throw new ApiError(400, "BAD_SIGNATURE", "wallet signature is not valid");
  const row = await one<{ message: string; expires_at: Date; used_at: Date | null; rialo_address: string; domain: string | null; purpose: string }>(
    ctx.db,
    "SELECT message, expires_at, used_at, rialo_address, domain, purpose FROM auth_nonces WHERE nonce=$1",
    [String(nonce)],
  );
  if (!row || row.purpose !== PURPOSE || row.rialo_address !== s.address || row.used_at || row.expires_at < ctx.now())
    throw new ApiError(401, "NONCE_INVALID", "this delete request expired, start again");
  if (row.domain !== new URL(site).host) throw new ApiError(401, "WRONG_SITE", "this delete request was made for another site");
  const ok = await verifyMessage({ address: s.address, message: row.message, signature }).catch(() => false);
  if (!ok) throw new ApiError(401, "BAD_SIGNATURE", "the signature is not from the wallet signed in here");

  return tx(ctx.db, async (c) => {
    const used = await c.query("UPDATE auth_nonces SET used_at=NOW() WHERE nonce=$1 AND used_at IS NULL", [String(nonce)]);
    if (used.rowCount !== 1) throw new ApiError(401, "NONCE_INVALID", "this delete request expired, start again");
    const me = await one<{ id: string }>(c, "SELECT id FROM creators WHERE id=$1 FOR UPDATE", [s.creatorId]);
    if (!me) throw new ApiError(404, "NOT_FOUND", "this account no longer exists");

    // Someone else's bond rides on an open dispute: it has to be settled first.
    const dispute = await one(
      c,
      `SELECT 1 FROM disputes d JOIN submissions su ON su.id=d.submission_id
       WHERE d.status IN ('open','re_evaluating') AND (d.challenger_id=$1 OR su.creator_id=$1) LIMIT 1`,
      [s.creatorId],
    );
    if (dispute) throw new ApiError(409, "OPEN_DISPUTE", "you have a dispute that is still open; you can delete your account once it is resolved");
    // A transfer already handed to the network must finish, or the treasury's nonces lose track of it.
    const payouts = await many<{ status: string }>(c, "SELECT status FROM rlo_payouts WHERE creator_id=$1 FOR UPDATE", [s.creatorId]);
    if (payouts.some((p) => p.status === "sending")) throw new ApiError(409, "PAYOUT_SENDING", "a $RLO transfer to your wallet is on its way; try again in a few minutes");

    const xs = await many<{ platform: string; platform_user_id: string; handle: string }>(
      c,
      `SELECT platform, platform_user_id, handle FROM social_identities WHERE creator_id=$1 AND is_active AND proof_method='${X_OAUTH}'`,
      [s.creatorId],
    );
    for (const x of xs) {
      await c.query("DELETE FROM community_members WHERE x_id=$1",[x.platform_user_id]);
      await c.query("INSERT INTO identity_wallet_moves(platform, platform_user_id, from_creator_id, to_creator_id, moved_at, reason, from_address) VALUES ($1,$2,NULL,NULL,$3,'deleted',$4)", [
        x.platform,
        x.platform_user_id,
        ctx.now(),
        s.address,
      ]);

    }
    const mine = "SELECT id FROM submissions WHERE creator_id=$1";
    await c.query(`DELETE FROM disputes WHERE challenger_id=$1 OR submission_id IN (${mine})`, [s.creatorId]);
    // Other creators' ledger lines that point at these posts keep their amounts, without the link.
    await c.query(`UPDATE rlo_ledger SET submission_id=NULL WHERE creator_id<>$1 AND submission_id IN (${mine})`, [s.creatorId]);
    await c.query("DELETE FROM rlo_ledger WHERE creator_id=$1", [s.creatorId]);
    await c.query("DELETE FROM submissions WHERE creator_id=$1", [s.creatorId]);
    await c.query("DELETE FROM access_gate_claims WHERE creator_id=$1", [s.creatorId]);
    await c.query("UPDATE creators SET referrer_id=NULL WHERE referrer_id=$1", [s.creatorId]);
    await c.query("DELETE FROM auth_nonces WHERE rialo_address=$1", [s.address]);
    await c.query("DELETE FROM wallet_reputation WHERE address=$1", [s.address]);
    // Everything else that belongs to the account goes with it (ON DELETE CASCADE): sessions, identities,
    // pictures, check-ins, streaks, leaderboard rows, snapshot entries, engagements, unsent payouts.
    await c.query("DELETE FROM creators WHERE id=$1", [s.creatorId]);
    return { deleted: true, address: s.address, xHandle: xs[0]?.handle ?? null };
  });
}
