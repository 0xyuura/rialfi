import { describe, expect, it } from "vitest";
import { WALLET_REP, nextWalletBand, nextWalletRefresh, walletBoost, walletRepDay, walletScore } from "../src/wallet-rep";

const empty = { ethTxCount: 0, baseTxCount: 0, ethBalance: 0, ensName: null };

describe("wallet reputation score", () => {
  it("an unused wallet scores 0 and gets no boost", () => {
    const r = walletScore(empty);
    expect(r.score).toBe(0);
    expect(walletBoost(r.score)).toBe(1);
  });

  it("3.0x is hard: it takes thousands of transactions on both chains, 5 ETH and ENS", () => {
    const top = walletScore({ ethTxCount: 2500, baseTxCount: 1200, ethBalance: 6, ensName: "someone.eth" });
    expect(top.score).toBeGreaterThanOrEqual(950);
    expect(walletBoost(top.score)).toBe(3);
    // A very old, very active Ethereum wallet that barely used Base stops at 2.5x.
    const ethOnly = walletScore({ ethTxCount: 5979, baseTxCount: 70, ethBalance: 9.1, ensName: "someone.eth" });
    expect(walletBoost(ethOnly.score)).toBe(2.5);
    expect(walletScore({ ethTxCount: 1e6, baseTxCount: 1e6, ethBalance: 1e4, ensName: "x.eth" }).score).toBe(WALLET_REP.maxScore);
  });

  it("parts are whole numbers, never above their max, and sum to the score", () => {
    const r = walletScore({ ethTxCount: 20, baseTxCount: 50, ethBalance: 0.05, ensName: null });
    for (const p of r.parts) {
      expect(Number.isInteger(p.points)).toBe(true);
      expect(p.points).toBeLessThanOrEqual(p.max);
    }
    expect(r.parts.reduce((a, p) => a + p.points, 0)).toBe(r.score);
    expect(walletBoost(r.score)).toBe(1.5); // an ordinary active wallet lands in the 1.5x band
    const doubled = walletScore({ ethTxCount: 200, baseTxCount: 200, ethBalance: 0.5, ensName: "me.eth" });
    expect(walletBoost(doubled.score)).toBe(2); // double points needs real, sustained use
  });

  it("the maxima add up to 1000", () => {
    expect(Object.values(WALLET_REP.parts).reduce((a, p) => a + p.max, 0)).toBe(1000);
  });

  it("more activity never lowers the score", () => {
    let prev = -1;
    for (const n of [0, 1, 5, 20, 100, 500, 1000, 5000]) {
      const s = walletScore({ ethTxCount: n, baseTxCount: n, ethBalance: n / 100, ensName: null }).score;
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
    }
  });

  it("boost bands step from 1.0x to 3.0x", () => {
    expect([0, 149, 150, 299, 300, 450, 599, 600, 780, 949, 950, 1000].map(walletBoost)).toEqual([1, 1, 1.25, 1.25, 1.5, 1.75, 1.75, 2, 2.5, 2.5, 3, 3]);
    expect(nextWalletBand(610)).toEqual({ min: 780, boost: 2.5 });
    expect(nextWalletBand(960)).toBeNull();
  });

  it("a score belongs to its UTC day and refreshes at the next 00:00 UTC", () => {
    const at = new Date("2026-12-22T23:59:00Z");
    expect(walletRepDay(at)).toBe("2026-12-22");
    expect(nextWalletRefresh(at).toISOString()).toBe("2026-12-23T00:00:00.000Z");
    expect(nextWalletRefresh(new Date("2026-12-23T00:00:00Z")).toISOString()).toBe("2026-12-24T00:00:00.000Z");
  });
});
