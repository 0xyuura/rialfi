/**
 * Epoch aggregation job (spec §3.3–3.5, AC-05): top-K points + smart engagement → mindshare → 3-pillar reputation,
 * all-time points ranking → tier → Merkle leaves.
 */
import type { Hex } from "./types";
import {
  blendedMindshareBps,
  chainScore,
  competitionRanks,
  epochPoints,
  percentile,
  rankTier,
  reputationTotal,
  socialScore,
  trustScore,
  type ChainActivity,
  type TrustInputs,
} from "./scoring";
import { MerkleTree, leafHash, scalePoints, type LeafData } from "./merkle";

export interface EpochCreatorInput {
  address: Hex;
  verified: boolean;
  submissionPoints: number[]; // final_points of valid (scored) submissions this epoch
  /** All-time points (every valid submission so far): the ranking that sets the tier. */
  totalPoints: number;
  /** Smart engagement score received this epoch (see smartEngagementScore). */
  smartEngagement?: number;
  prevRepSocial: number;
  chain: ChainActivity;
  trust: TrustInputs;
  streakShield?: boolean; // 14-day check-in streak → δ_inact = 0
}

export interface EpochCreatorResult {
  address: Hex;
  validSubmissions: number;
  rawEpochPoints: number;
  curvedScore: number;
  mindshareBps: number;
  repSocial: number;
  repOnchain: number;
  repTrust: number;
  repTotal: number;
  smartEngagement: number;
  totalPoints: number;
  tier: number;
  rank: number;
  leaf: LeafData;
  leafHash: Hex;
  proof: Hex[];
}

export interface EpochResult {
  epochId: number;
  pRef95: number;
  merkleRoot: Hex | null;
  creators: EpochCreatorResult[];
}

export function aggregateEpoch(epochId: number, inputs: readonly EpochCreatorInput[], alpha = 1.5): EpochResult {
  const pts = inputs.map((c) => epochPoints(c.submissionPoints));
  const active = pts.filter((p) => p > 0);
  const pRef95 = percentile(active, 95);
  const ms = blendedMindshareBps(pts, inputs.map((c) => c.smartEngagement ?? 0), alpha);
  // Tier = position in the all-time points ranking among verified creators.
  const rankable = inputs.map((c) => (c.verified ? c.totalPoints : 0));
  const ranks = competitionRanks(rankable);
  const ranked = rankable.filter((p) => p > 0).length;

  const partial = inputs.map((c, i) => {
    const P = pts[i]!;
    const repSocial = Math.round(socialScore({ prev: c.prevRepSocial, epochPoints: P, pRef95, active: P > 0, streakShield: c.streakShield }));
    const repOnchain = Math.round(chainScore(c.chain));
    const repTrust = Math.round(trustScore(c.trust));
    const repTotal = reputationTotal(repSocial, repOnchain, repTrust);
    return { c, P, repSocial, repOnchain, repTrust, repTotal, ms: ms[i]!, tier: rankTier(ranks[i]!, ranked) };
  });

  // Epoch rank: mindshare first (points and smart engagement this epoch), then reputation.
  const order = [...partial].sort((a, b) => b.ms - a.ms || b.repTotal - a.repTotal || a.c.address.localeCompare(b.c.address));

  const creators: EpochCreatorResult[] = order.map((p, idx) => {
    const tier = p.tier;
    const leaf: LeafData = {
      epochId,
      creator: p.c.address,
      repTotal: p.repTotal,
      repSocial: p.repSocial,
      repOnchain: p.repOnchain,
      repTrust: p.repTrust,
      tier,
      mindshareBps: p.ms,
      epochPointsScaled: scalePoints(p.P),
    };
    return {
      address: p.c.address,
      validSubmissions: p.c.submissionPoints.filter((x) => x > 0).length,
      rawEpochPoints: p.P,
      curvedScore: Math.pow(Math.max(p.P, 0), alpha),
      mindshareBps: p.ms,
      repSocial: p.repSocial,
      repOnchain: p.repOnchain,
      repTrust: p.repTrust,
      repTotal: p.repTotal,
      smartEngagement: p.c.smartEngagement ?? 0,
      totalPoints: p.c.totalPoints,
      tier,
      rank: idx + 1,
      leaf,
      leafHash: leafHash(leaf),
      proof: [],
    };
  });

  let merkleRoot: Hex | null = null;
  if (creators.length) {
    const tree = new MerkleTree(creators.map((c) => c.leafHash));
    merkleRoot = tree.root;
    creators.forEach((c, i) => (c.proof = tree.proof(i)));
  }
  return { epochId, pRef95, merkleRoot, creators };
}
