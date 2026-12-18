import { describe, expect, it } from "vitest";
import { privateKeyToAddress } from "viem/accounts";
import { buildSnapshot, type StandingInput } from "../src/standings";
import { MerkleTree, leafHash, verifyProof } from "../src/merkle";
import type { Hex } from "../src/types";

const LEAF_VECTOR = "0xb73bc5b6ae4b6b5fb1ab5a45e79f053243b54ca37be8f1b86e583590a8bab28e";

const addr = (i: number) => privateKeyToAddress(`0x${(i + 1).toString(16).padStart(64, "0")}` as Hex);
const AS_OF = 1_797_000_000;

function creators(n: number): StandingInput[] {
  return Array.from({ length: n }, (_, i) => ({
    address: addr(i),
    verified: i % 10 !== 9,
    points: i % 7 === 0 ? 0 : 100 + ((i * 37) % 900),
    validSubmissions: i % 7 === 0 ? 0 : (i % 12) + 1,
    chain: { walletAgeDays: i * 9, ecosystemTxCount: i * 3, stakedRlo: i * 20, governanceVotes: i % 4, retentionBalance: (i % 3) * 5 },
    trust: { verifiedChannels: (i % 3) + 1, cleanHistory: true, qualifiedReferrals: i % 4 },
    smartEngagement: i % 4 === 0 ? (i % 9) * 1.5 : 0,
  }));
}

describe("AC-05 all-time standings snapshot", () => {
  const input = creators(50);
  const r = buildSnapshot(AS_OF, input);

  it("mindshare sums to 1_000_000", () => {
    expect(r.creators.reduce((a, c) => a + c.mindshareBps, 0)).toBe(1_000_000);
  });
  it("every leaf carries the snapshot time and the all-time points", () => {
    for (const c of r.creators) {
      expect(c.leaf.asOf).toBe(AS_OF);
      expect(c.leaf.pointsScaled).toBe(BigInt(Math.round(c.points * 1e6)));
    }
  });
  it("creators with no points have no social score", () => {
    for (const c of r.creators.filter((c) => c.points === 0)) expect(c.repSocial).toBe(0);
  });
  it("unverified creators are tier 0 and ranks are 1..n", () => {
    for (const c of r.creators) if (!input.find((x) => x.address === c.address)!.verified) expect(c.tier).toBe(0);
    expect(r.creators.map((c) => c.rank)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });
  it("tier follows the all-time points ranking: most points is Legend, no points is Unranked", () => {
    const ranked = r.creators.filter((c) => c.tier > 0);
    const top = [...ranked].sort((a, b) => b.points - a.points)[0]!;
    expect(top.tier).toBe(6);
    for (const c of r.creators) if (c.points === 0) expect(c.tier).toBe(0);
    for (const a of ranked) for (const b of ranked) if (a.points > b.points) expect(a.tier).toBeGreaterThanOrEqual(b.tier);
  });
  it("smart engagement raises mindshare without breaking the 1e6 sum", () => {
    const without = buildSnapshot(AS_OF, input.map((c) => ({ ...c, smartEngagement: 0 })));
    const boosted = input.find((c) => (c.smartEngagement ?? 0) > 0 && c.points > 0)!;
    const ms = (res: typeof r) => res.creators.find((c) => c.address === boosted.address)!.mindshareBps;
    expect(ms(r)).toBeGreaterThan(ms(without));
    expect(without.creators.reduce((a, c) => a + c.mindshareBps, 0)).toBe(1_000_000);
  });
  it("is deterministic, changes root with asOf, and every proof verifies", () => {
    expect(buildSnapshot(AS_OF, input).merkleRoot).toBe(r.merkleRoot);
    expect(buildSnapshot(AS_OF + 1, input).merkleRoot).not.toBe(r.merkleRoot);
    for (const c of r.creators) expect(verifyProof(leafHash(c.leaf), c.proof, r.merkleRoot!)).toBe(true);
  });
  it("rejects an asOf that is not unix seconds", () => {
    expect(() => buildSnapshot(1.5, input)).toThrow();
  });
});
describe("Merkle tree", () => {
  it("handles odd leaf counts and rejects wrong proofs", () => {
    for (const n of [1, 2, 3, 5, 8, 13]) {
      const leaves = Array.from({ length: n }, (_, i) => `0x${(i + 7).toString(16).padStart(64, "0")}` as Hex);
      const t = new MerkleTree(leaves);
      leaves.forEach((l, i) => expect(verifyProof(l, t.proof(i), t.root)).toBe(true));
      if (n > 1) expect(verifyProof(leaves[0]!, t.proof(1), t.root)).toBe(false);
    }
  });
});

describe("leaf encoding", () => {
  it("matches the vector pinned in contracts/test/ScoreRootPassport.t.sol", () => {
    const h = leafHash({
      asOf: 1_797_000_000,
      creator: "0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf",
      repTotal: 612,
      repSocial: 540,
      repOnchain: 700,
      repTrust: 650,
      tier: 3,
      mindshareBps: 123_456,
      pointsScaled: 245_120_000n,
    });
    expect(h).toBe(LEAF_VECTOR);
  });
});
