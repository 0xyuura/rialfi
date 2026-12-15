/**
 * Epoch aggregation job (spec §3.3–3.5, AC-05): top-K points → mindshare → 3-pillar reputation → tier → Merkle leaves.
 */
import type { Hex } from "./types";
import {
  chainScore,
  epochPoints,
  mindshareBps,
  percentile,
  reputationTotal,
  socialScore,
  tierFor,
  trustScore,
  type ChainActivity,
  type TrustInputs,
} from "./scoring";
import { MerkleTree, leafHash, scalePoints, type LeafData } from "./merkle";

export interface EpochCreatorInput {
  address: Hex;
  verified: boolean;
  submissionPoints: number[]; // final_points of valid (scored) submissions this epoch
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
  const ms = mindshareBps(pts, alpha);

  const partial = inputs.map((c, i) => {
    const P = pts[i]!;
    const repSocial = Math.round(socialScore({ prev: c.prevRepSocial, epochPoints: P, pRef95, active: P > 0, streakShield: c.streakShield }));
    const repOnchain = Math.round(chainScore(c.chain));
    const repTrust = Math.round(trustScore(c.trust));
    const repTotal = reputationTotal(repSocial, repOnchain, repTrust);
    return { c, P, repSocial, repOnchain, repTrust, repTotal, ms: ms[i]! };
  });

  // percentile rank among verified creators (share strictly below)
  const verifiedScores = partial.filter((p) => p.c.verified).map((p) => p.repTotal);
  const order = [...partial].sort((a, b) => b.repTotal - a.repTotal || b.ms - a.ms || a.c.address.localeCompare(b.c.address));

  const creators: EpochCreatorResult[] = order.map((p, idx) => {
    const below = verifiedScores.filter((s) => s < p.repTotal).length;
    const pr = verifiedScores.length > 1 ? (below / verifiedScores.length) * 100 : undefined;
    const tier = tierFor(p.repTotal, { verified: p.c.verified, percentileRank: pr });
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
