/**
 * All-time standings snapshot (spec §3.3–3.5, AC-05): every creator's all-time points and smart engagement →
 * mindshare → 3-pillar reputation, all-time points ranking → tier → Merkle leaves for ScoreRoot.
 * A snapshot is taken at each leaderboard sync; `asOf` (unix seconds) is the moment it describes.
 */
import type { Hex } from "./types";
import {
  SCORING,
  blendedMindshareBps,
  chainScore,
  competitionRanks,
  percentile,
  rankTier,
  reputationTotal,
  socialScore,
  trustScore,
  type ChainActivity,
  type TrustInputs,
} from "./scoring";
import { MerkleTree, leafHash, scalePoints, type LeafData } from "./merkle";

export interface StandingInput {
  address: Hex;
  verified: boolean;
  /** All-time points: the sum of every valid (scored, undisputed) post. */
  points: number;
  validSubmissions: number;
  /** All-time smart engagement received (see smartEngagementScore). */
  smartEngagement?: number;
  chain: ChainActivity;
  trust: TrustInputs;
}

export interface StandingResult {
  address: Hex;
  validSubmissions: number;
  points: number;
  mindshareBps: number;
  repSocial: number;
  repOnchain: number;
  repTrust: number;
  repTotal: number;
  smartEngagement: number;
  tier: number;
  rank: number;
  leaf: LeafData;
  leafHash: Hex;
  proof: Hex[];
}

export interface StandingsSnapshot {
  asOf: number;
  pRef95: number;
  merkleRoot: Hex | null;
  creators: StandingResult[];
}

export function buildSnapshot(asOf: number, inputs: readonly StandingInput[], alpha: number = SCORING.alpha): StandingsSnapshot {
  if (!Number.isSafeInteger(asOf) || asOf < 0) throw new Error("asOf must be unix seconds");
  const pts = inputs.map((c) => Math.max(0, c.points));
  const pRef95 = percentile(pts.filter((p) => p > 0), 95);
  const ms = blendedMindshareBps(pts, inputs.map((c) => c.smartEngagement ?? 0), alpha);
  // Tier = position in the all-time points ranking among verified creators.
  const rankable = inputs.map((c, i) => (c.verified ? pts[i]! : 0));
  const ranks = competitionRanks(rankable);
  const ranked = rankable.filter((p) => p > 0).length;

  const partial = inputs.map((c, i) => {
    const P = pts[i]!;
    const repSocial = Math.round(socialScore(P, pRef95));
    const repOnchain = Math.round(chainScore(c.chain));
    const repTrust = Math.round(trustScore(c.trust));
    const repTotal = reputationTotal(repSocial, repOnchain, repTrust);
    return { c, P, repSocial, repOnchain, repTrust, repTotal, ms: ms[i]!, tier: rankTier(ranks[i]!, ranked) };
  });

  // Rank: mindshare first (all-time points and smart engagement), then reputation, then address for a stable order.
  const order = [...partial].sort((a, b) => b.ms - a.ms || b.repTotal - a.repTotal || a.c.address.localeCompare(b.c.address));

  const creators: StandingResult[] = order.map((p, idx) => {
    const leaf: LeafData = {
      asOf,
      creator: p.c.address,
      repTotal: p.repTotal,
      repSocial: p.repSocial,
      repOnchain: p.repOnchain,
      repTrust: p.repTrust,
      tier: p.tier,
      mindshareBps: p.ms,
      pointsScaled: scalePoints(p.P),
    };
    return {
      address: p.c.address,
      validSubmissions: p.c.validSubmissions,
      points: p.P,
      mindshareBps: p.ms,
      repSocial: p.repSocial,
      repOnchain: p.repOnchain,
      repTrust: p.repTrust,
      repTotal: p.repTotal,
      smartEngagement: p.c.smartEngagement ?? 0,
      tier: p.tier,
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
  return { asOf, pRef95, merkleRoot, creators };
}
