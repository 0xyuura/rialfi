/**
 * Final RialFi formulas — docs/rialfi-spec.md §3.
 * Pure functions only: the API worker, the epoch job and the web "score simulator" all share them.
 */

export const GATE_KEYS = ["alignment", "accuracy", "compliance", "originality"] as const;
export type GateKey = (typeof GATE_KEYS)[number];

export const SCORING = {
  gateBeta: 0.5,
  qualWeights: { ep: 0.35, tq: 0.4, me: 0.25 },
  submissionMix: { qual: 0.65, eng: 0.35 },
  engagement: {
    rt: { w: 0.25, ref: 200 },
    lk: { w: 0.15, ref: 500 },
    rp: { w: 0.2, ref: 100 },
    im: { w: 0.15, ref: 25_000 },
    qrWeight: 0.25,
  },
  platformLambda: { min: 0.85, max: 1.15, default: 1.0 },
  topK: 10,
  alpha: 1.5,
  rep: { social: 0.45, chain: 0.4, trust: 0.15 },
  socialEma: { prev: 0.7, current: 0.3 },
  inactivityDecay: 0.05,
  escalationSpread: 1.5,
  duplicateCosine: 0.88,
  quotas: { dailyMax: 2, weeklyMax: 7 },
  epochDays: 14,
} as const;

export function median(xs: readonly number[]): number {
  if (xs.length === 0) throw new Error("median of empty list");
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** §3.1 — gate multiplier from the (already median-aggregated) 4 gate scores in {0,1,2}. */
export function gateMultiplier(gates: readonly number[]): { pass: boolean; gStar: number; mGate: number } {
  if (gates.length !== 4) throw new Error("expected 4 gate scores");
  const pass = Math.min(...gates) > 0;
  const gStar = gates.reduce((a, b) => a + b, 0) / 4;
  const mGate = pass ? 1 + SCORING.gateBeta * (gStar - 1) : 0;
  return { pass, gStar, mGate };
}

/** Per-model quality composite on the 0–5 scale (used for the disagreement rule). */
export function qualityComposite(ep: number, tq: number, me: number): number {
  const w = SCORING.qualWeights;
  return w.ep * ep + w.tq * tq + w.me * me;
}

/** §3.2 — intrinsic quality in [0,1]. */
export function qQual(ep: number, tq: number, me: number): number {
  return clamp(qualityComposite(ep, tq, me) / 5, 0, 1);
}

const logNorm = (x: number, ref: number) => Math.log1p(Math.max(0, x)) / Math.log1p(ref);

/** §3.2 — log-damped engagement in [0,1]. `qr` is the AI reply-quality score in [0,1]. */
export function qEng(e: { reposts: number; likes: number; replies: number; impressions: number }, qr: number): number {
  const c = SCORING.engagement;
  const v =
    c.rt.w * logNorm(e.reposts, c.rt.ref) +
    c.lk.w * logNorm(e.likes, c.lk.ref) +
    c.rp.w * logNorm(e.replies, c.rp.ref) +
    c.im.w * logNorm(e.impressions, c.im.ref) +
    c.qrWeight * clamp(qr, 0, 1);
  return Math.min(1, v);
}

/** §3.3 — points for one submission. */
export function submissionPoints(mGate: number, qualityQ: number, engagementQ: number, lambda = 1.0): number {
  const l = clamp(lambda, SCORING.platformLambda.min, SCORING.platformLambda.max);
  return 100 * mGate * (SCORING.submissionMix.qual * qualityQ + SCORING.submissionMix.eng * engagementQ) * l;
}

/** §3.3 — top-K diminishing returns: Σ P_(k)/√k over the 10 best posts of the epoch. */
export function epochPoints(points: readonly number[]): number {
  return [...points]
    .filter((p) => p > 0)
    .sort((a, b) => b - a)
    .slice(0, SCORING.topK)
    .reduce((acc, p, i) => acc + p / Math.sqrt(i + 1), 0);
}

export const MINDSHARE_SCALE = 1_000_000; // 1e6 = 100%

/**
 * §3.4 — mindshare in "bps of 1e6". Largest-remainder rounding guarantees the sum is exactly
 * 1_000_000 whenever at least one creator has points (AC-05).
 */
export function mindshareBps(points: readonly number[], alpha: number = SCORING.alpha): number[] {
  const s = points.map((p) => Math.pow(Math.max(p, 0), alpha));
  const total = s.reduce((a, b) => a + b, 0);
  if (total <= 0) return points.map(() => 0);
  const exact = s.map((x) => (x / total) * MINDSHARE_SCALE);
  const floors = exact.map(Math.floor);
  let remainder = MINDSHARE_SCALE - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floors[i]! += 1;
    remainder -= 1;
  }
  return floors;
}

/** Linear-interpolated percentile (p in [0,100]) of the given values. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (s.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return s[lo]! + (s[hi]! - s[lo]!) * (rank - lo);
}

/**
 * §3.5 (1) — Social Quality EMA.
 * R_soc = (1-δ)·0.70·R_prev + 0.30·min(1000, 1000·ln(1+P)/ln(1+P_ref))
 * δ = 0.05 when the creator has 0 valid submissions this epoch, unless the 14-day streak shield is active.
 */
export function socialScore(args: { prev: number; epochPoints: number; pRef95: number; active: boolean; streakShield?: boolean }): number {
  const delta = !args.active && !args.streakShield ? SCORING.inactivityDecay : 0;
  const current = args.pRef95 > 0 ? Math.min(1000, (1000 * Math.log1p(Math.max(0, args.epochPoints))) / Math.log1p(args.pRef95)) : 0;
  return clamp((1 - delta) * SCORING.socialEma.prev * args.prev + SCORING.socialEma.current * current, 0, 1000);
}

/** Nucleus-derived retention curve (validated in docs/RESEARCH.md §4.2): Δ in percentage points. */
export function retentionDelta(r: number): number {
  const x = clamp(r, 0, 1);
  return x < 0.5 ? -100 * Math.pow(1 - 2 * x, 2) : 20 * (x - 0.5);
}

/** Daily decay of the accumulated retention balance toward 0 (2 pp / day). */
export function decayRetention(balance: number, days: number): number {
  return Math.sign(balance) * Math.max(0, Math.abs(balance) - 2 * days);
}

export interface ChainActivity {
  walletAgeDays: number;
  ecosystemTxCount: number;
  stakedRlo: number;
  governanceVotes: number;
  /** Accumulated retention balance (sum of retentionDelta per tracked asset, after decay). */
  retentionBalance: number;
}

/** §3.5 (2) — on-chain Rialo activity in [0,1000]. Normalisers are governance-tunable defaults. */
export function chainScore(a: ChainActivity): number {
  const age = clamp(a.walletAgeDays / 365, 0, 1);
  const tx = clamp(Math.log1p(a.ecosystemTxCount) / Math.log1p(500), 0, 1);
  const stake = clamp(Math.log1p(a.stakedRlo) / Math.log1p(10_000), 0, 1);
  const gov = clamp(a.governanceVotes / 10, 0, 1);
  const ret = clamp(a.retentionBalance, -150, 100);
  return clamp(250 * age + 300 * tx + 250 * stake + 200 * gov + ret, 0, 1000);
}

export interface TrustInputs {
  verifiedChannels: number;
  cleanHistory: boolean;
  qualifiedReferrals: number;
  /** Blueprint §2.1 milestones. */
  consistentStarter?: boolean;
  fullEpochStreak?: boolean;
}

/** §3.5 (3) — ecosystem trust in [0,1000], plus the blueprint streak bonuses. */
export function trustScore(t: TrustInputs): number {
  let s = 200 * Math.min(3, Math.max(0, t.verifiedChannels));
  if (t.cleanHistory) s += 250;
  let ref = 0;
  for (let i = 1; i <= t.qualifiedReferrals; i++) ref += 50 / i; // harmonic diminishing returns
  s += Math.min(150, ref);
  if (t.consistentStarter) s += 25;
  if (t.fullEpochStreak) s *= 1.05;
  return clamp(s, 0, 1000);
}

export function reputationTotal(social: number, chain: number, trust: number): number {
  const w = SCORING.rep;
  return clamp(Math.round(w.social * social + w.chain * chain + w.trust * trust), 0, 1000);
}

export const TIERS = [
  { id: 0, name: "Unverified", minScore: Infinity, minPercentile: Infinity, perks: "Browse and link accounts" },
  { id: 1, name: "Spark", minScore: 100, minPercentile: 10, perks: "Mint the Passport, join public campaigns" },
  { id: 2, name: "Signal", minScore: 300, minPercentile: 40, perks: "Early testnet access and community role" },
  { id: 3, name: "Conduit", minScore: 500, minPercentile: 70, perks: "Partner allowlists, 1× community vote" },
  { id: 4, name: "Architect", minScore: 700, minPercentile: 90, perks: "Allocation priority, SDK betas, 2× vote" },
  { id: 5, name: "Apex", minScore: 850, minPercentile: 98, perks: "Ecosystem council, fast-track grants, 3× vote" },
] as const;

/**
 * Tier mapping (§3.5 table): R ≥ threshold OR percentile rank (share of creators below you, 0–100)
 * in the corresponding top-X%. Unverified creators are always tier 0.
 */
export function tierFor(score: number, opts: { verified: boolean; percentileRank?: number }): number {
  if (!opts.verified) return 0;
  let tier = 0;
  for (const t of TIERS) {
    if (t.id === 0) continue;
    if (score >= t.minScore || (opts.percentileRank !== undefined && opts.percentileRank >= t.minPercentile)) tier = t.id;
  }
  return tier;
}

export function tierName(id: number): string {
  return TIERS[id]?.name ?? "Unverified";
}

/** Next tier score target, for the beginner "progress to next tier" bar. */
export function nextTierProgress(score: number, tier: number): { next: number | null; nextName: string | null; remaining: number; pct: number } {
  const next = TIERS[tier + 1];
  if (!next) return { next: null, nextName: null, remaining: 0, pct: 100 };
  const floor = tier === 0 ? 0 : TIERS[tier]!.minScore;
  const pct = clamp(((score - floor) / (next.minScore - floor)) * 100, 0, 100);
  return { next: next.minScore, nextName: next.name, remaining: Math.max(0, next.minScore - score), pct };
}
