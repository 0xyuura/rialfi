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

/** Splits MINDSHARE_SCALE across non-negative weights; largest-remainder rounding keeps the sum exact (AC-05). */
export function allocateBps(weights: readonly number[]): number[] {
  const w = weights.map((x) => Math.max(0, x));
  const total = w.reduce((a, b) => a + b, 0);
  if (total <= 0) return w.map(() => 0);
  const exact = w.map((x) => (x / total) * MINDSHARE_SCALE);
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

/**
 * §3.4 — points-only mindshare in "bps of 1e6": each creator's share of Σ P^α.
 * The sum is exactly 1_000_000 whenever at least one creator has points (AC-05).
 */
export function mindshareBps(points: readonly number[], alpha: number = SCORING.alpha): number[] {
  return allocateBps(points.map((p) => Math.pow(Math.max(p, 0), alpha)));
}

/* ---------------- Smart engagement (X) ---------------- */

/**
 * Smart engagement: public X replies and quotes that verified RialFi creators ("smart accounts")
 * make on another creator's scored post. Likes and reposts are not attributable without the X API,
 * so only replies and quotes count. The engager's tier sets the weight: a Legend quote counts 13× a Stone quote.
 */
export const SMART_ENGAGEMENT = {
  tierWeight: [0, 1, 2, 3, 5, 8, 13] as readonly number[],
  kindWeight: { quote: 1, reply: 0.6 },
  /** The same engager counts for at most this many interactions with one creator per epoch, each worth half the previous. */
  perPairCap: 3,
  perPairDecay: 0.5,
  /** Interactions one engager can log per UTC day. */
  dailyCapPerEngager: 10,
  /** A reply or quote must say something: at least this many characters once links and mentions are removed. */
  minChars: 40,
  /** Share of mindshare that comes from smart engagement; the rest comes from points. */
  mindshareWeight: 0.3,
} as const;

export type SmartEngagementKind = keyof typeof SMART_ENGAGEMENT.kindWeight;

export function smartEngagementWeight(engagerTier: number, kind: SmartEngagementKind): number {
  return (SMART_ENGAGEMENT.tierWeight[engagerTier] ?? 0) * SMART_ENGAGEMENT.kindWeight[kind];
}

/** One creator's smart engagement score for an epoch, from the interactions they received. */
export function smartEngagementScore(items: ReadonlyArray<{ engager: string; weight: number }>): number {
  const byEngager = new Map<string, number[]>();
  for (const it of items) {
    if (!(it.weight > 0)) continue;
    const list = byEngager.get(it.engager) ?? [];
    list.push(it.weight);
    byEngager.set(it.engager, list);
  }
  let total = 0;
  for (const ws of byEngager.values()) {
    ws.sort((a, b) => b - a)
      .slice(0, SMART_ENGAGEMENT.perPairCap)
      .forEach((w, k) => (total += w * Math.pow(SMART_ENGAGEMENT.perPairDecay, k)));
  }
  return Math.round(total * 1000) / 1000;
}

/** Text that counts toward the minimum length: links, @mentions and extra spaces removed. */
export function substantiveLength(text: string): number {
  return text.replace(/https?:\/\/\S+/g, "").replace(/@\w+/g, "").replace(/\s+/g, " ").trim().length;
}

/**
 * Mindshare with smart engagement: (1 − w)·(P^α share) + w·(smart engagement share), in bps of 1e6.
 * When nobody has smart engagement it equals the points-only mindshare; when nobody has points it is all engagement.
 */
export function blendedMindshareBps(points: readonly number[], smart: readonly number[], alpha: number = SCORING.alpha, weight: number = SMART_ENGAGEMENT.mindshareWeight): number[] {
  const p = points.map((x) => Math.pow(Math.max(x, 0), alpha));
  const e = points.map((_, i) => Math.max(0, smart[i] ?? 0));
  const pt = p.reduce((a, b) => a + b, 0);
  const et = e.reduce((a, b) => a + b, 0);
  if (pt <= 0 && et <= 0) return points.map(() => 0);
  const w = et <= 0 ? 0 : pt <= 0 ? 1 : clamp(weight, 0, 1);
  return allocateBps(p.map((x, i) => (pt > 0 ? (1 - w) * (x / pt) : 0) + (et > 0 ? w * (e[i]! / et) : 0)));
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

/**
 * Rank tiers: every ranked creator (verified, total points > 0) is ordered by all-time points.
 * A tier holds the top `topPct`% of that ranking, so the most points always means the highest tier
 * and #1 is always Legend. Creators with no scored post yet are tier 0 (Unranked).
 */
export const TIERS = [
  { id: 0, name: "Unranked", topPct: 0, perks: "Sign in with X and get one post scored to enter the ranking" },
  { id: 1, name: "Stone", topPct: 100, perks: "Mint the Passport, join public campaigns" },
  { id: 2, name: "Silver", topPct: 70, perks: "Early testnet access and community role" },
  { id: 3, name: "Gold", topPct: 45, perks: "Partner allowlists, free engagement refresh, 1× community vote" },
  { id: 4, name: "Emerald", topPct: 25, perks: "Tier-gated partner campaigns, 1.5× community vote" },
  { id: 5, name: "Sapphire", topPct: 10, perks: "Allocation priority, SDK betas, 2× vote" },
  { id: 6, name: "Legend", topPct: 2, perks: "Ecosystem council, fast-track grants, 3× vote" },
] as const;

export const TOP_TIER = TIERS.length - 1;

/** Lowest rank (1-based) that still belongs to `tier` when `ranked` creators are ranked. */
export function tierCutoffRank(tier: number, ranked: number): number {
  const t = TIERS[tier];
  if (!t || tier === 0 || ranked < 1) return 0;
  return Math.max(1, Math.ceil((ranked * t.topPct) / 100));
}

/** Tier for a competition rank (ties share the better rank) among `ranked` creators. */
export function rankTier(rank: number, ranked: number): number {
  if (!(rank >= 1) || rank > ranked) return 0;
  for (let t = TOP_TIER; t >= 1; t--) if (rank <= tierCutoffRank(t, ranked)) return t;
  return 1;
}

/** Competition ranks (1, 2, 2, 4 …) for points sorted in any order; zero or negative points stay unranked (0). */
export function competitionRanks(points: readonly number[]): number[] {
  const sorted = points.filter((p) => p > 0).sort((a, b) => b - a);
  return points.map((p) => (p > 0 ? sorted.indexOf(p) + 1 : 0));
}

export function tierName(id: number): string {
  return TIERS[id]?.name ?? "Unranked";
}

/**
 * What it takes to reach the next tier: the rank to reach and how many points the creator
 * holding that rank has now (equal points share a rank, so matching them is enough).
 */
export function nextTierTarget(args: { tier: number; points: number; ranked: number; pointsAtRank: (rank: number) => number | null }) {
  if (args.tier >= TOP_TIER) return { nextTier: null, nextName: null, targetRank: null, pointsNeeded: 0 };
  if (args.tier === 0) return { nextTier: 1, nextName: tierName(1), targetRank: null, pointsNeeded: 0 };
  const targetRank = tierCutoffRank(args.tier + 1, args.ranked);
  const holder = args.pointsAtRank(targetRank);
  const pointsNeeded = holder === null ? 0 : Math.max(0, Math.round((holder - args.points) * 10) / 10);
  return { nextTier: args.tier + 1, nextName: tierName(args.tier + 1), targetRank, pointsNeeded };
}

/* ---------------- Plain-word readings and the quality / engagement split ---------------- */

/** A judge score on the 0 to 5 scale, read as a word, so the number is never the only explanation. */
export function qualityWord(score: number): "Weak" | "Fair" | "Good" | "High" | "Very high" {
  if (score >= 4.5) return "Very high";
  if (score >= 3.5) return "High";
  if (score >= 2.5) return "Good";
  if (score >= 1.5) return "Fair";
  return "Weak";
}

/** The log-damped engagement value in [0, 1], read as a word. */
export function engagementWord(q: number): "Quiet" | "Modest" | "Strong" | "Very strong" {
  if (q >= 0.75) return "Very strong";
  if (q >= 0.5) return "Strong";
  if (q >= 0.25) return "Modest";
  return "Quiet";
}

/**
 * Splits a post's final points into the part its quality earned and the part its engagement earned.
 * Exact for submissionPoints(): both parts share the same gate multiplier and platform factor,
 * so the split follows the two weighted terms 0.65·Q_qual and 0.35·Q_eng.
 * Quality is judged once; engagement can still grow until the epoch closes.
 */
export function pointsSplit(finalPoints: number, qualityQ: number, engagementQ: number): { quality: number; engagement: number } {
  const q = SCORING.submissionMix.qual * Math.max(0, qualityQ);
  const e = SCORING.submissionMix.eng * Math.max(0, engagementQ);
  if (!(finalPoints > 0) || q + e <= 0) return { quality: 0, engagement: 0 };
  const quality = (finalPoints * q) / (q + e);
  return { quality, engagement: finalPoints - quality };
}
