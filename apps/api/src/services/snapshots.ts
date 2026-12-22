/**
 * All-time standings snapshots (spec §3.3–3.5, §6.2, AC-05). Standings never reset: every 6-hour leaderboard sync takes a
 * snapshot of everyone's all-time points, smart engagement, mindshare, reputation and tier, builds the Merkle tree
 * (core buildSnapshot) and proposes its root to ScoreRoot. Each root has its own 48-hour challenge window and is
 * finalized permissionlessly after it; an upheld appeal voids the root and the next sync publishes corrected standings.
 * A sync whose standings did not change publishes nothing.
 */
import { keccak256, stringToHex } from "viem";
import { SCORING, buildSnapshot, decayRetention, scalePoints, type Hex, type StandingInput } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one, tx, type Queryable } from "../db";
import { smartEngagementByCreator, syncLeaderboard } from "./tiers";

export const CHALLENGE_MS = SCORING.challengeHours * 3_600_000;

/** Statuses whose points count (an appealed post keeps its current score until the appeal is settled). */
export const COUNTED = "('scored','finalized','disputed')";

/** Every creator's inputs for the standings as they stood at `cutoff`. */
export async function loadStandingInputs(q: Queryable, cutoff: Date, now: Date): Promise<Array<StandingInput & { creatorId: string }>> {
  const rows = await many<{
    id: string;
    rialo_address: Hex;
    verified_count: number;
    points: number;
    posts: number;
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
  }>(
    q,
    `SELECT c.id, c.rialo_address,
       (SELECT COUNT(*)::int FROM social_identities si WHERE si.creator_id=c.id AND si.is_active AND si.verified_at <= $1) AS verified_count,
       COALESCE(p.points, 0)::float8 AS points, COALESCE(p.posts, 0)::int AS posts,
       a.wallet_age_days, a.ecosystem_tx_count, a.staked_rlo::text, a.governance_votes, a.retention_balance::text, a.updated_at AS chain_updated,
       EXISTS (SELECT 1 FROM submissions s WHERE s.creator_id=c.id AND s.slop_flags && ARRAY['PROMPT_INJECTION','MULTI_PROJECT_FARMING']) AS dirty,
       (SELECT COUNT(*)::int FROM creators r WHERE r.referrer_id=c.id AND r.current_tier >= 1) AS referrals,
       st.best_streak, st.current_streak
     FROM creators c
     LEFT JOIN LATERAL (SELECT SUM(final_points) AS points, COUNT(*) AS posts FROM submissions s
       WHERE s.creator_id=c.id AND s.status IN ${COUNTED} AND COALESCE(s.scored_at, s.submitted_at) <= $1) p ON TRUE
     LEFT JOIN creator_chain_activity a ON a.creator_id=c.id
     LEFT JOIN creator_streaks st ON st.creator_id=c.id
     WHERE NOT c.is_suspended AND (
       COALESCE(p.posts, 0) > 0 OR EXISTS (SELECT 1 FROM social_identities si WHERE si.creator_id=c.id AND si.is_active AND si.verified_at <= $1))
     ORDER BY c.rialo_address`,
    [cutoff],
  );
  const smart = await smartEngagementByCreator(q, cutoff);
  return rows.map((r) => {
    const daysSince = r.chain_updated ? Math.max(0, (now.getTime() - r.chain_updated.getTime()) / 86_400_000) : 0;
    return {
      creatorId: r.id,
      address: r.rialo_address,
      verified: r.verified_count > 0,
      points: r.points,
      validSubmissions: r.posts,
      smartEngagement: smart.get(r.id) ?? 0,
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
        fortnightStreak: (r.current_streak ?? 0) >= 14,
      },
    };
  });
}

type ManifestLeaf = Record<string, string | number>;

/** What the standings say, without the moment they were taken: two snapshots with the same content are the same standings. */
function contentHash(leaves: ManifestLeaf[]): Hex {
  return keccak256(stringToHex(JSON.stringify(leaves.map(({ asOf: _t, leafHash: _h, ...rest }) => rest))));
}

/**
 * Takes the snapshot for one leaderboard sync and proposes its root. Skips (returns null) when no creator has points yet
 * or when the standings are the same as the last snapshot that was not voided.
 */
export async function publishSnapshot(ctx: Ctx, slot: Date, cutoff: Date) {
  const inputs = await loadStandingInputs(ctx.db, cutoff, ctx.now());
  const asOf = Math.floor(cutoff.getTime() / 1000);
  const snap = buildSnapshot(asOf, inputs);
  if (!snap.merkleRoot || !snap.creators.some((c) => c.points > 0)) return null;

  const leaves: ManifestLeaf[] = snap.creators.map((r) => ({ ...r.leaf, pointsScaled: r.leaf.pointsScaled.toString(), leafHash: r.leafHash }));
  const content = contentHash(leaves);
  const last = await one<{ content_hash: string; as_of: Date }>(ctx.db, "SELECT content_hash, as_of FROM snapshots WHERE status<>'voided' ORDER BY as_of DESC LIMIT 1");
  if (last?.content_hash === content) return null;
  const newest = await one<{ as_of: Date }>(ctx.db, "SELECT as_of FROM snapshots ORDER BY as_of DESC LIMIT 1");
  if (newest && Math.floor(newest.as_of.getTime() / 1000) >= asOf) return null; // ScoreRoot only accepts newer snapshots

  const manifest = { asOf, pRef95: snap.pRef95, merkleRoot: snap.merkleRoot, leaves };
  // Content address of the manifest (pinned to IPFS by the ops pipeline; the hash makes it verifiable either way).
  const cid = `rialfi-manifest:${keccak256(stringToHex(JSON.stringify(manifest)))}`;
  let txHash: Hex | null = null;
  if (ctx.chain.enabled) txHash = await ctx.chain.proposeSnapshot(snap.merkleRoot, cid, asOf, snap.creators.length, scalePoints(snap.pRef95));
  const proposedAt = ctx.now();
  const byAddr = new Map(inputs.map((i) => [i.address, i.creatorId]));

  await tx(ctx.db, async (c) => {
    await c.query(
      `INSERT INTO snapshots(merkle_root, as_of, slot_at, content_hash, p_ref_95, total_creators, ipfs_manifest_cid, manifest_json, proposed_at, challenge_deadline, propose_tx_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [snap.merkleRoot, new Date(asOf * 1000), slot, content, snap.pRef95.toFixed(6), snap.creators.length, cid, JSON.stringify(manifest), proposedAt, new Date(proposedAt.getTime() + CHALLENGE_MS), txHash],
    );
    const rows = snap.creators.map((r) => ({ r, id: byAddr.get(r.address)! }));
    await c.query(
      `INSERT INTO snapshot_leaves(merkle_root, creator_id, rank, valid_submissions, points, smart_engagement, mindshare_bps, rep_social, rep_onchain, rep_trust, rep_total, tier, leaf_hash, proof)
       SELECT $1, * FROM unnest($2::uuid[], $3::int[], $4::int[], $5::numeric[], $6::numeric[], $7::int[], $8::smallint[], $9::smallint[], $10::smallint[], $11::smallint[], $12::smallint[], $13::text[], $14::jsonb[])`,
      [
        snap.merkleRoot,
        rows.map((x) => x.id),
        rows.map((x) => x.r.rank),
        rows.map((x) => x.r.validSubmissions),
        rows.map((x) => x.r.points.toFixed(6)),
        rows.map((x) => x.r.smartEngagement.toFixed(3)),
        rows.map((x) => x.r.mindshareBps),
        rows.map((x) => x.r.repSocial),
        rows.map((x) => x.r.repOnchain),
        rows.map((x) => x.r.repTrust),
        rows.map((x) => x.r.repTotal),
        rows.map((x) => x.r.tier),
        rows.map((x) => x.r.leafHash),
        rows.map((x) => JSON.stringify(x.r.proof)),
      ],
    );
    await c.query(
      `UPDATE creators c SET current_rep_score=v.rep, updated_at=NOW()
       FROM (SELECT unnest($1::uuid[]) AS id, unnest($2::smallint[]) AS rep) v WHERE c.id=v.id AND c.current_rep_score<>v.rep`,
      [rows.map((x) => x.id), rows.map((x) => x.r.repTotal)],
    );
  });
  return { merkleRoot: snap.merkleRoot, asOf: new Date(asOf * 1000).toISOString(), ipfsManifestCid: cid, totalCreators: snap.creators.length, onchainTxHash: txHash };
}

/** Finalizes every snapshot whose 48-hour window has passed with no open appeal, and marks posts past their window final. */
export async function finalizeDue(ctx: Ctx, log: (m: string) => void = () => {}) {
  const now = ctx.now();
  const due = await many<{ merkle_root: Hex }>(
    ctx.db,
    `SELECT merkle_root FROM snapshots s WHERE status='proposed' AND challenge_deadline <= $1
       AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.snapshot_root=s.merkle_root AND d.status IN ('open','re_evaluating'))
     ORDER BY as_of`,
    [now],
  );
  const done: Hex[] = [];
  for (const s of due) {
    try {
      const txHash = ctx.chain.enabled ? await ctx.chain.finalizeSnapshot(s.merkle_root) : null;
      await ctx.db.query("UPDATE snapshots SET status='finalized', finalized_at=$2, finalize_tx_hash=$3 WHERE merkle_root=$1 AND status='proposed'", [s.merkle_root, now, txHash]);
      done.push(s.merkle_root);
    } catch (e) {
      log(`snapshot ${s.merkle_root} finalize failed: ${(e as Error).message}`);
    }
  }
  // A post's own 48-hour appeal window: once it passes with no open appeal, the score is final.
  await ctx.db.query("UPDATE submissions SET status='finalized' WHERE status='scored' AND scored_at <= $1", [new Date(now.getTime() - CHALLENGE_MS)]);
  return done;
}

/**
 * Keeps the leaderboard sync current, publishes the snapshot for it once, and finalizes due snapshots.
 * Cheap when there is nothing to do: one lookup per call.
 */
export async function maintainSnapshots(ctx: Ctx, log: (m: string) => void = () => {}) {
  const slot = await syncLeaderboard(ctx);
  const claimed = await one<{ cutoff_at: Date }>(
    ctx.db,
    "UPDATE leaderboard_syncs SET snapshot_checked=TRUE WHERE slot_at=$1 AND NOT snapshot_checked RETURNING cutoff_at",
    [slot],
  );
  let published: Awaited<ReturnType<typeof publishSnapshot>> = null;
  if (claimed) {
    try {
      published = await publishSnapshot(ctx, slot, claimed.cutoff_at);
      if (published) log(`snapshot ${published.merkleRoot} proposed (${published.totalCreators} creators)`);
    } catch (e) {
      await ctx.db.query("UPDATE leaderboard_syncs SET snapshot_checked=FALSE WHERE slot_at=$1", [slot]);
      log(`snapshot publish failed: ${(e as Error).message}`);
    }
  }
  const finalized = await finalizeDue(ctx, log);
  return { slot, published, finalized };
}

function snapshotView(s: Record<string, unknown> | null) {
  if (!s) return null;
  return {
    merkleRoot: s.merkle_root as string,
    asOf: (s.as_of as Date).toISOString(),
    status: s.status as string,
    totalCreators: s.total_creators as number,
    challengeDeadline: (s.challenge_deadline as Date).toISOString(),
    finalizedAt: s.finalized_at ? (s.finalized_at as Date).toISOString() : null,
    manifestCid: s.ipfs_manifest_cid as string,
    proposeTx: (s.propose_tx_hash as string | null) ?? null,
  };
}

const SNAP_COLS = "merkle_root, as_of, status, total_creators, challenge_deadline, finalized_at, ipfs_manifest_cid, propose_tx_hash";

/** The newest snapshot, the newest final one, and all-time totals for the public header. */
export async function snapshotStatus(ctx: Ctx) {
  const [latest, final, totals] = await Promise.all([
    one<Record<string, unknown>>(ctx.db, `SELECT ${SNAP_COLS} FROM snapshots WHERE status<>'voided' ORDER BY as_of DESC LIMIT 1`),
    one<Record<string, unknown>>(ctx.db, `SELECT ${SNAP_COLS} FROM snapshots WHERE status='finalized' ORDER BY as_of DESC LIMIT 1`),
    one<{ posts: number; creators: number }>(ctx.db, `SELECT COUNT(*)::int AS posts, COUNT(DISTINCT creator_id)::int AS creators FROM submissions WHERE status IN ${COUNTED}`),
  ]);
  return {
    intervalHours: SCORING.snapshotHours,
    challengeHours: SCORING.challengeHours,
    latest: snapshotView(latest),
    latestFinalized: snapshotView(final),
    scoredPosts: totals?.posts ?? 0,
    activeCreators: totals?.creators ?? 0,
  };
}

/** A creator's leaf and Merkle proof in one snapshot ("latest" = the newest finalized one), for the Passport and gates. */
export async function snapshotProof(ctx: Ctx, rootOrLatest: string, creatorId: string, address: string) {
  const root =
    rootOrLatest === "latest"
      ? (await one<{ merkle_root: string }>(ctx.db, "SELECT merkle_root FROM snapshots WHERE status='finalized' ORDER BY as_of DESC LIMIT 1"))?.merkle_root
      : /^0x[0-9a-fA-F]{64}$/.test(rootOrLatest)
        ? rootOrLatest.toLowerCase()
        : null;
  if (!root) throw new ApiError(404, "NOT_FOUND", "no final snapshot yet");
  const r = await one<Record<string, unknown>>(
    ctx.db,
    `SELECT l.*, s.as_of, s.status, s.challenge_deadline, s.ipfs_manifest_cid FROM snapshot_leaves l JOIN snapshots s ON s.merkle_root=l.merkle_root
     WHERE l.merkle_root=$1 AND l.creator_id=$2`,
    [root, creatorId],
  );
  if (!r) throw new ApiError(404, "NOT_FOUND", "this creator is not in that snapshot");
  const asOf = Math.floor((r.as_of as Date).getTime() / 1000);
  return {
    merkleRoot: root,
    asOf,
    status: r.status,
    finalized: r.status === "finalized",
    challengeDeadline: r.challenge_deadline,
    manifestCid: r.ipfs_manifest_cid,
    leaf: {
      asOf,
      creator: address,
      repTotal: r.rep_total,
      repSocial: r.rep_social,
      repOnchain: r.rep_onchain,
      repTrust: r.rep_trust,
      tier: r.tier,
      mindshareBps: r.mindshare_bps,
      pointsScaled: scalePoints(Number(r.points)).toString(),
    },
    leafHash: r.leaf_hash,
    proof: r.proof,
    passportAddress: ctx.chain.deployment?.ReputationPassport ?? null,
  };
}

/** The open snapshot an on-chain appeal about a post scored at `scoredAt` should challenge: the newest one that includes it. */
export async function challengeableSnapshot(q: Queryable, scoredAt: Date, now: Date) {
  return one<{ merkle_root: Hex; challenge_deadline: Date }>(
    q,
    "SELECT merkle_root, challenge_deadline FROM snapshots WHERE status IN ('proposed','challenged') AND as_of >= $1 AND challenge_deadline > $2 ORDER BY as_of DESC LIMIT 1",
    [scoredAt, now],
  );
}
