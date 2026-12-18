/**
 * Standings Merkle tree compatible with OpenZeppelin MerkleProof (sorted-pair keccak256).
 * Leaf = keccak256(abi.encode(asOf, creator, repTotal, repSocial, repOnchain, repTrust, tier, mindshareBps, pointsScaled))
 * exactly as ScoreRoot.sol / RialFiTypes.sol LeafLib (spec §6.2).
 */
import { encodeAbiParameters, keccak256, concat, getAddress } from "viem";
import type { Hex } from "./types";

export interface LeafData {
  /** Unix seconds of the snapshot (uint64 on chain). */
  asOf: number;
  creator: Hex;
  repTotal: number;
  repSocial: number;
  repOnchain: number;
  repTrust: number;
  tier: number;
  mindshareBps: number;
  pointsScaled: bigint; // all-time points × 1e6
}

export const POINTS_SCALE = 1_000_000;

export function scalePoints(points: number): bigint {
  return BigInt(Math.round(points * POINTS_SCALE));
}

export function leafHash(l: LeafData): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "uint64" },
        { type: "address" },
        { type: "uint16" },
        { type: "uint16" },
        { type: "uint16" },
        { type: "uint16" },
        { type: "uint8" },
        { type: "uint32" },
        { type: "uint256" },
      ],
      [BigInt(l.asOf), getAddress(l.creator), l.repTotal, l.repSocial, l.repOnchain, l.repTrust, l.tier, l.mindshareBps, l.pointsScaled],
    ),
  );
}

export function hashPair(a: Hex, b: Hex): Hex {
  return BigInt(a) < BigInt(b) ? keccak256(concat([a, b])) : keccak256(concat([b, a]));
}

export class MerkleTree {
  readonly layers: Hex[][];

  constructor(leaves: readonly Hex[]) {
    if (leaves.length === 0) throw new Error("empty Merkle tree");
    this.layers = [[...leaves]];
    while (this.layers[this.layers.length - 1]!.length > 1) {
      const prev = this.layers[this.layers.length - 1]!;
      const next: Hex[] = [];
      for (let i = 0; i < prev.length; i += 2) next.push(i + 1 < prev.length ? hashPair(prev[i]!, prev[i + 1]!) : prev[i]!);
      this.layers.push(next);
    }
  }

  get root(): Hex {
    return this.layers[this.layers.length - 1]![0]!;
  }

  proof(index: number): Hex[] {
    const out: Hex[] = [];
    let idx = index;
    for (let l = 0; l < this.layers.length - 1; l++) {
      const layer = this.layers[l]!;
      const sib = idx ^ 1;
      if (sib < layer.length) out.push(layer[sib]!);
      idx = Math.floor(idx / 2);
    }
    return out;
  }
}

export function verifyProof(leaf: Hex, proof: readonly Hex[], root: Hex): boolean {
  return proof.reduce((acc, p) => hashPair(acc, p), leaf).toLowerCase() === root.toLowerCase();
}

/** CampaignVault allocation leaf: keccak256(abi.encode(campaignId, creator, amount)). */
export function allocationLeaf(campaignId: Hex, creator: Hex, amount: bigint): Hex {
  return keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }, { type: "uint256" }], [campaignId, getAddress(creator), amount]));
}
