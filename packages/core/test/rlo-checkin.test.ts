import { describe, expect, it } from "vitest";
import { ONE_RLO, formatRlo, parseRlo, quoteSubmission, refreshFee, settleDeposit } from "../src/rlo";
import { applyCheckin, calendar7d, liveStreak, type StreakState } from "../src/checkin";
import { quotaStatus } from "../src/quota";
import { cosineSimilarity, isDuplicate, localEmbedding } from "../src/similarity";

describe("$RLO deposit economics", () => {
  it("free voucher → 0, boosted → 2.5, regular → 5", () => {
    expect(quoteSubmission({ freeVouchers: 1, boostedToday: false })).toMatchObject({ depositAtto: 0n, usesFreeVoucher: true });
    expect(quoteSubmission({ freeVouchers: 0, boostedToday: true }).depositAtto).toBe(25n * ONE_RLO / 10n);
    expect(quoteSubmission({ freeVouchers: 0, boostedToday: false }).depositAtto).toBe(5n * ONE_RLO);
  });
  it("pass → 80% refund / 20% treasury; fail → 50% burn / 50% pool; nothing lost to rounding", () => {
    const amt = 5n * ONE_RLO + 1n;
    const p = settleDeposit(amt, true);
    expect(p.refundToCreator).toBe((amt * 8000n) / 10000n);
    expect(p.refundToCreator + p.toTreasury).toBe(amt);
    const f = settleDeposit(amt, false);
    expect(f.refundToCreator).toBe(0n);
    expect(f.burned + f.toDisputePool).toBe(amt);
  });
  it("refresh is free from tier 3", () => {
    expect(refreshFee(2)).toBe(ONE_RLO);
    expect(refreshFee(3)).toBe(0n);
  });
  it("format/parse round trip", () => {
    expect(formatRlo(parseRlo("2.5"))).toBe("2.5");
    expect(formatRlo(-4n * ONE_RLO)).toBe("-4");
    expect(() => parseRlo("1e18")).toThrow();
  });
});

describe("Daily Check-In streaks", () => {
  const empty: StreakState = { currentStreak: 0, bestStreak: 0, lastCheckinDay: null, restDayUsedAt: null };
  it("builds a streak with milestones at day 3, 7 and 14", () => {
    let s = empty;
    const seen: string[] = [];
    for (let d = 1; d <= 14; d++) {
      const r = applyCheckin(s, `2026-12-${String(d).padStart(2, "0")}`, d % 2 ? "free_sig" : "rlo_boosted");
      s = r.next;
      seen.push(...r.milestones.map((m) => `${d}:${m}`));
    }
    expect(s.currentStreak).toBe(14);
    expect(seen).toEqual(["3:consistent_starter", "7:weekly_refund_voucher", "14:weekly_refund_voucher", "14:fortnight_streak"]);
  });
  it("boosted gives 15 points, free 5", () => {
    expect(applyCheckin(empty, "2026-12-01", "rlo_boosted").consistencyPoints).toBe(15);
    expect(applyCheckin(empty, "2026-12-01", "free_sig").consistencyPoints).toBe(5);
  });
  it("one missed day uses the rest day; a second within 14 days resets", () => {
    let s = applyCheckin(empty, "2026-12-01", "free_sig").next;
    s = applyCheckin(s, "2026-12-02", "free_sig").next;
    const r = applyCheckin(s, "2026-12-04", "free_sig"); // missed 03
    expect(r.usedRestDay).toBe(true);
    expect(r.next.currentStreak).toBe(3);
    expect(r.next.restDayUsedAt).toBe("2026-12-03");
    const r2 = applyCheckin(r.next, "2026-12-06", "free_sig"); // missed 05, cooldown active
    expect(r2.next.currentStreak).toBe(1);
    expect(() => applyCheckin(r2.next, "2026-12-06", "free_sig")).toThrow("ALREADY_CHECKED_IN");
  });
  it("live streak & calendar", () => {
    const s: StreakState = { currentStreak: 5, bestStreak: 5, lastCheckinDay: "2026-12-10", restDayUsedAt: null };
    expect(liveStreak(s, "2026-12-11")).toBe(5);
    expect(liveStreak(s, "2026-12-12")).toBe(5);
    expect(liveStreak(s, "2026-12-13")).toBe(0);
    const cal = calendar7d([{ day: "2026-12-10", mode: "rlo_boosted", usedRestDay: false }], "2026-12-11", null);
    expect(cal).toHaveLength(7);
    expect(cal[5]).toEqual({ day: "2026-12-10", status: "boosted" });
    expect(cal[6]).toEqual({ day: "2026-12-11", status: "today" });
  });
});

describe("quotas & duplicates", () => {
  it("2 per day / 7 per rolling week", () => {
    expect(quotaStatus(["2026-12-11", "2026-12-11"], "2026-12-11")).toMatchObject({ allowed: false, reason: "DAILY_LIMIT" });
    const week = ["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-10"];
    expect(quotaStatus(week, "2026-12-11")).toMatchObject({ allowed: false, reason: "WEEKLY_LIMIT", weeklyUsed: 7 });
    expect(quotaStatus(week, "2026-12-12").allowed).toBe(true);
  });
  it("local embedding flags near-copies but not distinct posts", () => {
    const a = "Rialo's REX runtime lets contracts call HTTPS APIs natively through TEE web calls — no oracle middleman. Here's my demo.";
    const b = "Rialo's REX runtime lets contracts call HTTPS APIs natively via TEE web calls - no oracle middleman! Here's my demo";
    const c = "Thread: how reactive transactions on Rialo schedule epoch finalization without keepers, with code.";
    expect(isDuplicate(cosineSimilarity(localEmbedding(a), localEmbedding(b)))).toBe(true);
    expect(isDuplicate(cosineSimilarity(localEmbedding(a), localEmbedding(c)))).toBe(false);
  });
});
