/**
 * Epoch close job (spec §3.3–3.5, AC-05): DB → aggregateEpoch → epoch_scores + creators → EpochScoreRoot.proposeEpochRoot.
 * Finalization is optimistic: permissionless after the 48h challenge window when no dispute is open.
 */
import { keccak256, stringToHex } from "viem";
import { aggregateEpoch, decayRetention, scalePoints, type EpochCreatorInput, type Hex } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one, tx, type Queryable } from "../db";
import { epochBounds, ensureEpoch } from "./epochs";
import { refreshTiers, smartEngagementByCreator } from "./tiers";

const CHALLENGE_MS = 48 * 3_600_000;

/** Statuses whose points count toward the epoch (disputed rows keep their current score until resolved). */
export const COUNTED = "('scored','finalized','disputed')";

export async function loadEpochInputs(q: Queryable, epochId: number, now: Date): Promise<Array<EpochCreatorInput & { creatorId: string }>> {
  const rows = await many<{
    id: string;
    rialo_address: Hex;
    verified_count: number;
    points: number[] | null;
    prev_social: number | null;
    wallet_age_days: number | null;
    ecosystem_tx_count: number | null;
    staked_rlo: string | null;
    governance_votes: number | null;
    retention_balance: string | null;
    chain_updated: Date | null;
    dirty: boolean;
    referrals: number;
    best_streak: number | null;
    current_streak: number | null;
    total_points: number;
  }>(
    q,
    `SELECT c.id, c.rialo_address,
       (SELECT COUNT(*)::int FROM social_identities si WHERE si.creator_id=c.id AND si.is_active) AS verified_count,
       (SELECT array_agg(final_points::float8 ORDER BY final_points DESC) FROM submissions s WHERE s.creator_id=c.id AND s.epoch_id=$1 AND s.status IN ${COUNTED}) AS points,
       (SELECT rep_social FROM epoch_scores es WHERE es.creator_id=c.id AND es.epoch_id < $1 ORDER BY es.epoch_id DESC LIMIT 1) AS prev_social,
       a.wallet_age_days, a.ecosystem_tx_count, a.staked_rlo::text, a.governance_votes, a.retention_balance::text, a.updated_at AS chain_updated,
       EXISTS (SELECT 1 FROM submissions s WHERE s.creator_id=c.id AND s.slop_flags && ARRAY['PROMPT_INJECTION','MULTI_PROJECT_FARMING']) AS dirty,
       (SELECT COUNT(*)::int FROM creators r WHERE r.referrer_id=c.id AND r.current_tier >= 1) AS referrals,
       st.best_streak, st.current_streak,
       (SELECT COALESCE(SUM(final_points),0)::float8 FROM submissions s WHERE s.creator_id=c.id AND s.epoch_id <= $1 AND s.status IN ${COUNTED}) AS total_points
     FROM creators c
     LEFT JOIN creator_chain_activity a ON a.creator_id=c.id
     LEFT JOIN creator_streaks st ON st.creator_id=c.id
     WHERE NOT c.is_suspended AND (
       EXISTS (SELECT 1 FROM submissions s WHERE s.creator_id=c.id AND s.epoch_id=$1)
       OR EXISTS (SELECT 1 FROM epoch_scores es WHERE es.creator_id=c.id)
       OR EXISTS (SELECT 1 FROM social_identities si WHERE si.creator_id=c.id AND si.is_active))
     ORDER BY c.rialo_address`,
    [epochId],
  );
  const smart = await smartEngagementByCreator(q, epochId);
  return rows.map((r) => {
    const daysSince = r.chain_updated ? Math.max(0, (now.getTime() - r.chain_updated.getTime()) / 86_400_000) : 0;
    return {
      creatorId: r.id,
      address: r.rialo_address,
      verified: r.verified_count > 0,
      submissionPoints: r.points ?? [],
      totalPoints: r.total_points,
      smartEngagement: smart.get(r.id) ?? 0,
      prevRepSocial: r.prev_social ?? 0,
      chain: {
        walletAgeDays: r.wallet_age_days ?? 0,
        ecosystemTxCount: r.ecosystem_tx_count ?? 0,
        stakedRlo: Number(r.staked_rlo ?? 0),
        governanceVotes: r.governance_votes ?? 0,
        retentionBalance: decayRetention(Number(r.retention_balance ?? 0), daysSince),
      },
      trust: {
        verifiedChannels: r.verified_count,
        cleanHistory: !r.dirty,
        qualifiedReferrals: r.referrals,
        consistentStarter: (r.best_streak ?? 0) >= 3,
        fullEpochStreak: (r.current_streak ?? 0) >= 14,
      },
      streakShield: (r.current_streak ?? 0) >= 14,
    };
  });
}

/** Aggregates and persists an epoch. Re-runnable until the root is proposed (or when amending after an upheld dispute). */
export async function computeAndStoreEpoch(ctx: Ctx, epochId: number, opts: { amend?: boolean } = {}) {
  return tx(ctx.db, async (c) => {
    await ensureEpoch(ctx, c, epochId);
    const ep = await one<{ is_finalized: boolean; proposed_at: Date | null }>(c, "SELECT is_finalized, proposed_at FROM epochs WHERE epoch_id=$1 FOR UPDATE", [epochId]);
    if (ep!.is_finalized) throw new ApiError(409, "EPOCH_FINALIZED", `epoch ${epochId} is already final`);
    if (ep!.proposed_at && !opts.amend) throw new ApiError(409, "EPOCH_PROPOSED", `epoch ${epochId} root already proposed`);

    const inputs = await loadEpochInputs(c, epochId, ctx.now());
    const result = aggregateEpoch(epochId, inputs);
    const byAddr = new Map(inputs.map((i) => [i.address, i.creatorId]));

    await c.query("DELETE FROM epoch_scores WHERE epoch_id=$1", [epochId]);
    for (const r of result.creators) {
      const creatorId = byAddr.get(r.address)!;
      await c.query(
        `INSERT INTO epoch_scores(epoch_id, creator_id, valid_submissions, raw_epoch_points, curved_score, mindshare_bps, rep_social, rep_onchain, rep_trust, rep_total, tier, rank_in_epoch, merkle_leaf_hash, merkle_proof, smart_engagement, total_points)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [epochId, creatorId, r.validSubmissions, r.rawEpochPoints.toFixed(6), r.curvedScore.toFixed(6), r.mindshareBps, r.repSocial, r.repOnchain, r.repTrust, r.repTotal, r.tier, r.rank, r.leafHash, JSON.stringify(r.proof), r.smartEngagement.toFixed(3), r.totalPoints.toFixed(6)],
      );
      await c.query("UPDATE creators SET current_rep_score=$2, updated_at=NOW() WHERE id=$1", [creatorId, r.repTotal]);
    }
    // The live tier is the all-time points ranking (it includes posts scored after this epoch).
    await refreshTiers(c);
    const manifest = {
      epochId,
      pRef95: result.pRef95,
      merkleRoot: result.merkleRoot,
      leaves: result.creators.map((r) => ({ ...r.leaf, epochPointsScaled: r.leaf.epochPointsScaled.toString(), leafHash: r.leafHash })),
    };
    // Content address of the manifest (pinned to IPFS by the ops pipeline; the hash makes it verifiable either way).
    const cid = `rialfi-manifest:${keccak256(stringToHex(JSON.stringify(manifest)))}`;
    await c.query("UPDATE epochs SET p_ref_95=$2, merkle_root=$3, ipfs_manifest_cid=$4, total_creators=$5, manifest_json=$6 WHERE epoch_id=$1", [
      epochId,
      result.pRef95.toFixed(6),
      result.merkleRoot,
      cid,
      result.creators.length,
      JSON.stringify(manifest),
    ]);
    return { result, cid };
  });
}

export async function closeEpoch(ctx: Ctx, epochId: number, opts: { force?: boolean } = {}) {
  const { endsAt } = epochBounds(ctx, epochId);
  if (!opts.force && ctx.now() < endsAt) throw new ApiError(409, "EPOCH_OPEN", `epoch ${epochId} ends at ${endsAt.toISOString()}`);
  const pending = await one<{ n: number }>(ctx.db, "SELECT COUNT(*)::int AS n FROM submissions WHERE epoch_id=$1 AND status IN ('evaluating','escalated')", [epochId]);
  if (pending!.n > 0 && !opts.force) throw new ApiError(409, "EVALUATIONS_PENDING", `${pending!.n} submission(s) are still being scored`);

  const { result, cid } = await computeAndStoreEpoch(ctx, epochId);
  let txHash: Hex | null = null;
  if (result.merkleRoot && ctx.chain.enabled) {
    txHash = await ctx.chain.proposeEpochRoot(epochId, result.merkleRoot, cid, result.creators.length, scalePoints(result.pRef95));
  }
  const proposedAt = ctx.now();
  await ctx.db.query("UPDATE epochs SET proposed_at=$2, challenge_deadline=$3, onchain_tx_hash=$4 WHERE epoch_id=$1", [
    epochId,
    proposedAt,
    new Date(proposedAt.getTime() + CHALLENGE_MS),
    txHash,
  ]);
  return {
    epochId,
    merkleRoot: result.merkleRoot,
    ipfsManifestCid: cid,
    pRef95: result.pRef95,
    totalCreators: result.creators.length,
    challengeDeadline: new Date(proposedAt.getTime() + CHALLENGE_MS).toISOString(),
    onchainTxHash: txHash,
    top: result.creators.slice(0, 10).map((r) => ({ address: r.address, repTotal: r.repTotal, tier: r.tier, mindshareBps: r.mindshareBps, points: r.rawEpochPoints })),
  };
}

export async function finalizeEpoch(ctx: Ctx, epochId: number) {
  const ep = await one<{ proposed_at: Date | null; challenge_deadline: Date | null; is_finalized: boolean }>(ctx.db, "SELECT proposed_at, challenge_deadline, is_finalized FROM epochs WHERE epoch_id=$1", [epochId]);
  if (!ep?.proposed_at) throw new ApiError(409, "EPOCH_NOT_PROPOSED", "epoch root not proposed yet");
  if (ep.is_finalized) return { epochId, alreadyFinalized: true };
  if (ctx.now() < ep.challenge_deadline!) throw new ApiError(409, "CHALLENGE_WINDOW_OPEN", `the 48-hour appeal window ends ${ep.challenge_deadline!.toISOString()}`);
  const open = await one<{ n: number }>(
    ctx.db,
    "SELECT COUNT(*)::int AS n FROM disputes d JOIN submissions s ON s.id=d.submission_id WHERE s.epoch_id=$1 AND d.status IN ('open','re_evaluating')",
    [epochId],
  );
  if (open!.n > 0) throw new ApiError(409, "DISPUTES_OPEN", `${open!.n} appeal(s) still open`);
  const txHash = ctx.chain.enabled ? await ctx.chain.finalizeEpoch(epochId) : null;
  await tx(ctx.db, async (c) => {
    await c.query("UPDATE epochs SET is_finalized=TRUE, finalized_at=NOW(), onchain_tx_hash=COALESCE($2, onchain_tx_hash) WHERE epoch_id=$1", [epochId, txHash]);
    await c.query("UPDATE submissions SET status='finalized' WHERE epoch_id=$1 AND status='scored'", [epochId]);
  });
  return { epochId, finalized: true, onchainTxHash: txHash };
}
