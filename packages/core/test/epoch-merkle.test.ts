import { describe, expect, it } from "vitest";
import { privateKeyToAddress } from "viem/accounts";
import { aggregateEpoch, type EpochCreatorInput } from "../src/epoch";
import { MerkleTree, leafHash, verifyProof } from "../src/merkle";
import { epochPoints } from "../src/scoring";
import type { Hex } from "../src/types";

const addr = (i: number) => privateKeyToAddress(`0x${(i + 1).toString(16).padStart(64, "0")}` as Hex);

function creators(n: number): EpochCreatorInput[] {
  return Array.from({ length: n }, (_, i) => ({
    address: addr(i),
    verified: i % 10 !== 9,
    submissionPoints: i % 7 === 0 ? [] : Array.from({ length: (i % 12) + 1 }, (_, k) => 40 + ((i * 13 + k * 7) % 90)),
    prevRepSocial: 300 + (i % 5) * 50,
    chain: { walletAgeDays: i * 9, ecosystemTxCount: i * 3, stakedRlo: i * 20, governanceVotes: i % 4, retentionBalance: (i % 3) * 5 },
    trust: { verifiedChannels: (i % 3) + 1, cleanHistory: true, qualifiedReferrals: i % 4 },
  }));
}

describe("AC-05 epoch aggregation determinism", () => {
  const input = creators(50);
  const r = aggregateEpoch(1, input);

  it("mindshare sums to 1_000_000", () => {
    expect(r.creators.reduce((a, c) => a + c.mindshareBps, 0)).toBe(1_000_000);
  });
  it("raw points follow the 1/√k top-10 weighting", () => {
    for (const c of r.creators) {
      const src = input.find((x) => x.address === c.address)!;
      expect(c.rawEpochPoints).toBeCloseTo(epochPoints(src.submissionPoints), 10);
    }
  });
  it("inactive creators decay exactly 5%", () => {
    for (const c of r.creators.filter((c) => c.rawEpochPoints === 0)) {
      const src = input.find((x) => x.address === c.address)!;
      expect(c.repSocial).toBe(Math.round(0.95 * 0.7 * src.prevRepSocial));
    }
  });
  it("unverified creators are tier 0 and ranks are 1..n", () => {
    for (const c of r.creators) if (!input.find((x) => x.address === c.address)!.verified) expect(c.tier).toBe(0);
    expect(r.creators.map((c) => c.rank)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });
  it("is deterministic and every proof verifies against the root", () => {
    expect(aggregateEpoch(1, input).merkleRoot).toBe(r.merkleRoot);
    for (const c of r.creators) expect(verifyProof(leafHash(c.leaf), c.proof, r.merkleRoot!)).toBe(true);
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
