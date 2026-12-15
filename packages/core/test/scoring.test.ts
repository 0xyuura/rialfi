import { describe, expect, it } from "vitest";
import {
  epochPoints,
  gateMultiplier,
  mindshareBps,
  nextTierProgress,
  qEng,
  qQual,
  reputationTotal,
  retentionDelta,
  socialScore,
  submissionPoints,
  tierFor,
  trustScore,
  decayRetention,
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
  it("composite + tiers", () => {
    expect(reputationTotal(1000, 1000, 1000)).toBe(1000);
    expect(reputationTotal(500, 400, 600)).toBe(Math.round(225 + 160 + 90));
    expect(tierFor(900, { verified: false })).toBe(0);
    expect(tierFor(99, { verified: true })).toBe(0);
    expect(tierFor(100, { verified: true })).toBe(1);
    expect(tierFor(500, { verified: true })).toBe(3);
    expect(tierFor(850, { verified: true })).toBe(5);
    expect(tierFor(120, { verified: true, percentileRank: 92 })).toBe(4);
  });
  it("next-tier progress", () => {
    expect(nextTierProgress(400, 2)).toMatchObject({ next: 500, nextName: "Conduit", remaining: 100, pct: 50 });
    expect(nextTierProgress(900, 5).next).toBeNull();
  });
});
