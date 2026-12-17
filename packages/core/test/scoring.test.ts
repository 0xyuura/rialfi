import { describe, expect, it } from "vitest";
import {
  epochPoints,
  engagementWord,
  pointsSplit,
  qualityWord,
  gateMultiplier,
  blendedMindshareBps,
  competitionRanks,
  mindshareBps,
  nextTierTarget,
  rankTier,
  smartEngagementScore,
  smartEngagementWeight,
  substantiveLength,
  qEng,
  qQual,
  reputationTotal,
  retentionDelta,
  socialScore,
  submissionPoints,
  trustScore,
  decayRetention,
  TIERS,
} from "../src/scoring";

describe("§3.1 gate multiplier", () => {
  it("fails when any gate is 0", () => expect(gateMultiplier([2, 2, 0, 2])).toMatchObject({ pass: false, mGate: 0 }));
  it("is 1.0 for all-basic gates and 1.5 for all-strong", () => {
    expect(gateMultiplier([1, 1, 1, 1]).mGate).toBe(1);
    expect(gateMultiplier([2, 2, 2, 2]).mGate).toBe(1.5);
    expect(gateMultiplier([2, 1, 2, 1]).mGate).toBe(1.25);
  });
});

describe("§3.2 quality & engagement", () => {
  it("qQual maps 0–5 composite to 0–1", () => {
    expect(qQual(5, 5, 5)).toBe(1);
    expect(qQual(0, 0, 0)).toBe(0);
    expect(qQual(4, 3, 2)).toBeCloseTo((0.35 * 4 + 0.4 * 3 + 0.25 * 2) / 5, 10);
  });
  it("qEng hits exactly 1 at reference counts with perfect reply quality", () => {
    expect(qEng({ reposts: 200, likes: 500, replies: 100, impressions: 25000 }, 1)).toBeCloseTo(1, 10);
  });
  it("qEng is log-damped and capped at 1", () => {
    const a = qEng({ reposts: 10, likes: 10, replies: 10, impressions: 1000 }, 0.5);
    const b = qEng({ reposts: 100, likes: 100, replies: 100, impressions: 10000 }, 0.5);
    expect(b).toBeGreaterThan(a);
    expect(b / a).toBeLessThan(2); // 10× raw engagement ≠ 10× score
    expect(qEng({ reposts: 1e9, likes: 1e9, replies: 1e9, impressions: 1e12 }, 1)).toBe(1);
  });
});

describe("§3.3 submission & epoch points", () => {
  it("P_sub scales with M_gate and lambda (clamped)", () => {
    expect(submissionPoints(1.5, 1, 1, 1)).toBeCloseTo(150, 10);
    expect(submissionPoints(1, 1, 1, 9)).toBeCloseTo(115, 10);
    expect(submissionPoints(0, 1, 1)).toBe(0);
  });
  it("top-K 1/√k weighting matches the spec example", () => {
    expect(epochPoints([120])).toBe(120);
    expect(epochPoints([120, 120]) - 120).toBeCloseTo(84.85, 2);
    const ten = Array(10).fill(120);
    expect(epochPoints(ten) - epochPoints(ten.slice(0, 9))).toBeCloseTo(37.95, 2);
    // the 11th post adds nothing
    expect(epochPoints(Array(11).fill(120))).toBeCloseTo(epochPoints(ten), 10);
  });
});

describe("§3.4 mindshare", () => {
  it("sums to exactly 1e6 and follows alpha=1.5", () => {
    const pts = [100, 50, 25, 3.3, 0, 77.7];
    const ms = mindshareBps(pts);
    expect(ms.reduce((a, b) => a + b, 0)).toBe(1_000_000);
    expect(ms[4]).toBe(0);
    expect(ms[0]! / ms[1]!).toBeCloseTo(Math.pow(2, 1.5), 2);
  });
  it("is all zeros when nobody scored", () => expect(mindshareBps([0, 0])).toEqual([0, 0]));
});

describe("§3.5 reputation", () => {
  it("inactive creators decay by exactly 5% relative to the undecayed EMA", () => {
    const active = socialScore({ prev: 600, epochPoints: 0, pRef95: 200, active: true });
    const inactive = socialScore({ prev: 600, epochPoints: 0, pRef95: 200, active: false });
    expect(inactive).toBeCloseTo(active * 0.95, 10);
    expect(inactive).toBeCloseTo(0.95 * 0.7 * 600, 10);
  });
  it("14-day streak shield disables inactivity decay", () => {
    expect(socialScore({ prev: 600, epochPoints: 0, pRef95: 200, active: false, streakShield: true })).toBeCloseTo(0.7 * 600, 10);
  });
  it("social current term caps at 1000 at P_ref", () => {
    expect(socialScore({ prev: 0, epochPoints: 200, pRef95: 200, active: true })).toBeCloseTo(300, 10);
  });
  it("retention curve matches the validated Nucleus points", () => {
    expect(retentionDelta(0)).toBe(-100);
    expect(retentionDelta(0.25)).toBe(-25);
    expect(retentionDelta(0.5)).toBe(0);
    expect(retentionDelta(0.75)).toBe(5);
    expect(retentionDelta(1)).toBe(10);
    expect(decayRetention(-25, 5)).toBe(-15);
    expect(decayRetention(5, 10)).toBe(0);
  });
  it("trust caps channels at 3 and referrals at 150", () => {
    expect(trustScore({ verifiedChannels: 5, cleanHistory: true, qualifiedReferrals: 100 })).toBe(1000);
    expect(trustScore({ verifiedChannels: 1, cleanHistory: false, qualifiedReferrals: 1 })).toBe(250);
  });
  it("reputation composite", () => {
    expect(reputationTotal(1000, 1000, 1000)).toBe(1000);
    expect(reputationTotal(500, 400, 600)).toBe(Math.round(225 + 160 + 90));
  });
  it("rank tiers: top 2% Legend, 10% Sapphire, 25% Emerald, 45% Gold, 70% Silver, rest Stone", () => {
    // 100 ranked creators
    expect(rankTier(1, 100)).toBe(6);
    expect(rankTier(2, 100)).toBe(6);
    expect(rankTier(3, 100)).toBe(5);
    expect(rankTier(10, 100)).toBe(5);
    expect(rankTier(11, 100)).toBe(4);
    expect(rankTier(25, 100)).toBe(4);
    expect(rankTier(26, 100)).toBe(3);
    expect(rankTier(45, 100)).toBe(3);
    expect(rankTier(70, 100)).toBe(2);
    expect(rankTier(71, 100)).toBe(1);
    expect(rankTier(100, 100)).toBe(1);
    // #1 is always Legend, even alone; no rank is Unranked
    expect(rankTier(1, 1)).toBe(6);
    expect(rankTier(2, 3)).toBe(3);
    expect(rankTier(0, 10)).toBe(0);
    expect(rankTier(11, 10)).toBe(0);
    expect(TIERS.map((t) => t.name)).toEqual(["Unranked", "Stone", "Silver", "Gold", "Emerald", "Sapphire", "Legend"]);
  });
  it("competition ranks share ties and skip zero points", () => {
    expect(competitionRanks([50, 80, 80, 0, 10])).toEqual([3, 1, 1, 0, 4]);
  });
  it("next-tier target names the rank and the points to match", () => {
    const pts = [900, 700, 500, 300, 100];
    const at = (r: number) => pts[r - 1] ?? null;
    expect(nextTierTarget({ tier: 2, points: 300, ranked: 5, pointsAtRank: at })).toMatchObject({ nextName: "Gold", targetRank: 3, pointsNeeded: 200 });
    expect(nextTierTarget({ tier: 6, points: 900, ranked: 5, pointsAtRank: at }).nextTier).toBeNull();
    expect(nextTierTarget({ tier: 0, points: 0, ranked: 5, pointsAtRank: at })).toMatchObject({ nextName: "Stone", pointsNeeded: 0 });
  });
  it("smart engagement: tier-weighted, quotes over replies, capped per engager", () => {
    expect(smartEngagementWeight(6, "quote")).toBe(13);
    expect(smartEngagementWeight(5, "quote")).toBe(8);
    expect(smartEngagementWeight(1, "reply")).toBeCloseTo(0.6);
    expect(smartEngagementWeight(0, "quote")).toBe(0);
    // one engager quoting 5 times: 8 + 4 + 2, the rest ignored
    const spam = Array.from({ length: 5 }, () => ({ engager: "a", weight: 8 }));
    expect(smartEngagementScore(spam)).toBe(14);
    // two different engagers count in full
    expect(smartEngagementScore([{ engager: "a", weight: 8 }, { engager: "b", weight: 8 }])).toBe(16);
    expect(substantiveLength("@RialoHQ   nice https://x.com/a/status/1 ")).toBe(4);
  });
  it("blended mindshare: 70% points share + 30% smart engagement share, exact 1e6", () => {
    const pts = [100, 100, 0];
    expect(blendedMindshareBps(pts, [0, 0, 0])).toEqual(mindshareBps(pts));
    const b = blendedMindshareBps(pts, [10, 0, 10]);
    expect(b.reduce((a, x) => a + x, 0)).toBe(1_000_000);
    expect(b[0]).toBe(500_000); // 0.7·0.5 + 0.3·0.5
    expect(b[2]).toBe(150_000); // engagement only: 0.3·0.5
    expect(blendedMindshareBps([0, 0], [3, 1])).toEqual([750_000, 250_000]);
  });
});

describe("plain-word readings and points split", () => {
  it("reads judge scores as words at the documented edges", () => {
    expect([0, 1.5, 2.5, 3.5, 4.5, 5].map(qualityWord)).toEqual(["Weak", "Fair", "Good", "High", "Very high", "Very high"]);
    expect([0, 0.25, 0.5, 0.75, 1].map(engagementWord)).toEqual(["Quiet", "Modest", "Strong", "Very strong", "Very strong"]);
  });
  it("splits final points exactly into quality and engagement", () => {
    const { mGate } = gateMultiplier([2, 2, 1, 2]);
    const total = submissionPoints(mGate, 0.7, 0.3);
    const s = pointsSplit(total, 0.7, 0.3);
    expect(s.quality + s.engagement).toBeCloseTo(total, 9);
    expect(s.quality).toBeCloseTo(100 * mGate * 0.65 * 0.7, 9);
    expect(pointsSplit(0, 0.7, 0.3)).toEqual({ quality: 0, engagement: 0 });
  });
});
