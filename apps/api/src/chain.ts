/**
 * On-chain bridge (viem). Every $RLO claim the API accepts is verified from the tx receipt's events;
 * the scorer key settles deposits, proposes epoch roots and signs identity attestations.
 * When no chain is configured the API runs off-chain only (simulated $RLO must be explicitly allowed).
 */
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  defineChain,
  encodeFunctionData,
  encodeAbiParameters,
  getAddress,
  http,
  keccak256,
  encodePacked,
  type Hex as VHex,
  type PublicClient,
  type WalletClient,
  type Account,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  AccessGateAbi,
  DailyCheckInAbi,
  DisputeModuleAbi,
  EpochScoreRootAbi,
  IdentityRegistryAbi,
  RloTokenAbi,
  SubmissionFeeEscrowAbi,
  PLATFORM_ID,
  type Hex,
  type SocialPlatform,
} from "@rialfi/core";
import type { Config, Deployment } from "./config";

export class ChainError extends Error {
  constructor(
    readonly code: "NO_CHAIN" | "TX_NOT_FOUND" | "TX_FAILED" | "EVENT_MISMATCH",
    message: string,
  ) {
    super(message);
  }
}

/** Deterministic escrow key, computable before the post is fetched: keccak256(creator ‖ canonicalUrl). */
export function submissionHashFor(creator: Hex, canonicalUrl: string): Hex {
  return keccak256(encodePacked(["address", "string"], [getAddress(creator), canonicalUrl]));
}

export function platformIdHash(platform: SocialPlatform, platformUserId: string): Hex {
  return keccak256(encodePacked(["string"], [`${platform}:${platformUserId.toLowerCase()}`]));
}

export interface Chain {
  readonly enabled: boolean;
  readonly deployment: Deployment | null;
  readonly scorerAddress: Hex | null;
  /** Where creators pay $RLO fees (grants and rewards are sent from the scorer key). */
  readonly treasury: Hex | null;
  rloBalanceOf(address: Hex): Promise<bigint>;
  /**
   * Signs (without sending) a $RLO transfer from the treasury key. The hash is known before anything
   * reaches the network, so a payout can be recorded first and then broadcast, and rebroadcast as the
   * same transaction: one nonce, one hash, so it can never land twice.
   */
  signRloPayment(to: Hex, amount: bigint): Promise<{ hash: Hex; raw: Hex; nonce: number }>;
  /** Broadcasts a signed transaction. A node that already has it counts as success. */
  broadcastRaw(raw: Hex): Promise<void>;
  /** Waits up to `timeoutMs` for a receipt: success / reverted, or pending if none came. */
  waitTx(txHash: Hex, timeoutMs: number): Promise<"success" | "reverted" | "pending">;
  /** The treasury key's mined nonce: every nonce below it is used. */
  confirmedNonce(): Promise<number>;
  /** success / reverted, or pending while the network has no receipt yet. */
  txStatus(txHash: Hex): Promise<"success" | "reverted" | "pending">;
  verifySubmissionDeposit(txHash: Hex, submissionHash: Hex, creator: Hex, minAmount: bigint): Promise<{ amount: bigint }>;
  verifyBoostedCheckIn(txHash: Hex, creator: Hex, utcDayIndex: number): Promise<{ amount: bigint; streak: number }>;
  verifyRloTransfer(txHash: Hex, from: Hex, to: Hex, minAmount: bigint): Promise<{ amount: bigint }>;
  verifyDisputeOpened(txHash: Hex, challenger: Hex, submissionHash: Hex): Promise<{ disputeId: bigint; bond: bigint }>;
  settleSubmission(submissionHash: Hex, passed: boolean): Promise<Hex>;
  proposeEpochRoot(epochId: number, root: Hex, cid: string, totalCreators: number, pRef95Scaled: bigint): Promise<Hex>;
  recordFreeCheckIns(addresses: Hex[], utcDayIndex: number): Promise<Hex>;
  attestIdentity(creator: Hex, platform: SocialPlatform, idHash: Hex, proofHash: Hex): Promise<{ signature: Hex; calldata: Hex }>;
  disputeCalldata(epochId: number, submissionHash: Hex, reasonCode: number, evidenceCid: string, bond: bigint): Hex;
  faucet(to: Hex, rlo: bigint, eth: bigint): Promise<Hex[]>;
  resolveDispute(disputeId: bigint, upheld: boolean, amendedRoot: Hex | null, amendedCid: string, attestation: Hex): Promise<Hex>;
  finalizeEpoch(epochId: number): Promise<Hex>;
  hasAccess(gateId: bigint, user: Hex): Promise<boolean>;
}

export function createChain(cfg: Config): Chain {
  const d = cfg.deployment;
  const account: Account | null = cfg.scorerKey ? privateKeyToAccount(cfg.scorerKey) : null;
  const enabled = Boolean(cfg.rpcUrl && d && account);
  const chainDef = d
    ? defineChain({ id: d.chainId, name: d.chainId === 84532 ? "Base Sepolia" : `rialo-${d.chainId}`, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [cfg.rpcUrl ?? "http://127.0.0.1:8545"] } } })
    : undefined;
  const pub: PublicClient | null = enabled ? (createPublicClient({ chain: chainDef, transport: http(cfg.rpcUrl!) }) as PublicClient) : null;
  const wallet: WalletClient | null = enabled ? createWalletClient({ account: account!, chain: chainDef, transport: http(cfg.rpcUrl!) }) : null;

  const need = () => {
    if (!enabled || !pub || !wallet || !d) throw new ChainError("NO_CHAIN", "chain not configured (RPC_URL, SCORER_PRIVATE_KEY, deployment file)");
    return { pub, wallet, d };
  };

  async function receiptLogs(txHash: Hex) {
    const { pub } = need();
    let r;
    try {
      r = await pub.getTransactionReceipt({ hash: txHash as VHex });
    } catch {
      throw new ChainError("TX_NOT_FOUND", "transaction not found on chain yet");
    }
    if (r.status !== "success") throw new ChainError("TX_FAILED", "transaction reverted");
    return r.logs;
  }

  function events<A extends readonly unknown[]>(logs: Awaited<ReturnType<typeof receiptLogs>>, address: Hex, abi: A) {
    const out: Array<{ eventName: string; args: Record<string, unknown> }> = [];
    for (const l of logs) {
      if (l.address.toLowerCase() !== address.toLowerCase()) continue;
      try {
        const ev = decodeEventLog({ abi: abi as never, data: l.data, topics: l.topics }) as unknown as { eventName: string; args: Record<string, unknown> };
        out.push(ev);
      } catch {
        /* other event */
      }
    }
    return out;
  }

  async function send(address: Hex, abi: readonly unknown[], functionName: string, args: readonly unknown[]): Promise<Hex> {
    const { pub, wallet } = need();
    const hash = await wallet.writeContract({ address, abi: abi as never, functionName: functionName as never, args: args as never, account: account!, chain: chainDef });
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new ChainError("TX_FAILED", `${functionName} reverted`);
    return hash;
  }

  return {
    enabled,
    deployment: d,
    scorerAddress: account?.address ?? null,
    treasury: enabled ? getAddress(d?.Treasury ?? account!.address) : null,

    async rloBalanceOf(address) {
      const { pub, d } = need();
      return (await pub.readContract({ address: d.RloToken, abi: RloTokenAbi, functionName: "balanceOf", args: [getAddress(address)] })) as bigint;
    },

    async signRloPayment(to, amount) {
      const { wallet, d } = need();
      const data = encodeFunctionData({ abi: RloTokenAbi, functionName: "transfer", args: [getAddress(to), amount] });
      const req = await wallet.prepareTransactionRequest({ account: account!, chain: chainDef, to: d.RloToken, data });
      const raw = (await wallet.signTransaction(req as never)) as VHex;
      return { hash: keccak256(raw) as Hex, raw: raw as Hex, nonce: Number(req.nonce) };
    },

    async broadcastRaw(raw) {
      const { wallet } = need();
      try {
        await wallet.sendRawTransaction({ serializedTransaction: raw as VHex });
      } catch (e) {
        if (!/already known|known transaction|already imported/i.test((e as Error).message)) throw e;
      }
    },

    async waitTx(txHash, timeoutMs) {
      const { pub } = need();
      try {
        const r = await pub.waitForTransactionReceipt({ hash: txHash as VHex, timeout: timeoutMs });
        return r.status === "success" ? "success" : "reverted";
      } catch {
        return "pending";
      }
    },

    async confirmedNonce() {
      const { pub } = need();
      return pub.getTransactionCount({ address: account!.address, blockTag: "latest" });
    },

    async txStatus(txHash) {
      const { pub } = need();
      try {
        const r = await pub.getTransactionReceipt({ hash: txHash as VHex });
        return r.status === "success" ? "success" : "reverted";
      } catch {
        return "pending";
      }
    },

    async verifySubmissionDeposit(txHash, submissionHash, creator, minAmount) {
      const { d } = need();
      const ev = events(await receiptLogs(txHash), d.SubmissionFeeEscrow, SubmissionFeeEscrowAbi).find(
        (e) => e.eventName === "SubmissionDeposited" && (e.args.submissionHash as string).toLowerCase() === submissionHash.toLowerCase(),
      );
      if (!ev || getAddress(ev.args.creator as string) !== getAddress(creator)) throw new ChainError("EVENT_MISMATCH", "this deposit does not match the submission");
      const amount = ev.args.amount as bigint;
      if (amount < minAmount) throw new ChainError("EVENT_MISMATCH", "deposit is smaller than the quoted amount");
      return { amount };
    },

    async verifyBoostedCheckIn(txHash, creator, day) {
      const { d } = need();
      const ev = events(await receiptLogs(txHash), d.DailyCheckIn, DailyCheckInAbi).find((e) => e.eventName === "CheckedIn");
      if (!ev || getAddress(ev.args.user as string) !== getAddress(creator) || Number(ev.args.utcDay) !== day || (ev.args.rloAmount as bigint) === 0n) {
        throw new ChainError("EVENT_MISMATCH", "check-in transaction does not match this wallet or today");
      }
      return { amount: ev.args.rloAmount as bigint, streak: Number(ev.args.streakCount) };
    },

    async verifyRloTransfer(txHash, from, to, minAmount) {
      const { d } = need();
      const ev = events(await receiptLogs(txHash), d.RloToken, RloTokenAbi).find(
        (e) => e.eventName === "Transfer" && getAddress(e.args.from as string) === getAddress(from) && getAddress(e.args.to as string) === getAddress(to),
      );
      if (!ev || (ev.args.value as bigint) < minAmount) throw new ChainError("EVENT_MISMATCH", "$RLO transfer missing or too small");
      return { amount: ev.args.value as bigint };
    },

    async verifyDisputeOpened(txHash, challenger, submissionHash) {
      const { d } = need();
      const ev = events(await receiptLogs(txHash), d.DisputeModule, DisputeModuleAbi).find((e) => e.eventName === "DisputeOpened");
      if (!ev || getAddress(ev.args.challenger as string) !== getAddress(challenger) || (ev.args.submissionHash as string).toLowerCase() !== submissionHash.toLowerCase()) {
        throw new ChainError("EVENT_MISMATCH", "appeal transaction does not match");
      }
      return { disputeId: ev.args.disputeId as bigint, bond: ev.args.bond as bigint };
    },

    async settleSubmission(submissionHash, passed) {
      const { d } = need();
      return send(d.SubmissionFeeEscrow, SubmissionFeeEscrowAbi, "settleSubmissionDeposit", [submissionHash, passed]);
    },

    async proposeEpochRoot(epochId, root, cid, totalCreators, pRef95Scaled) {
      const { d } = need();
      return send(d.EpochScoreRoot, EpochScoreRootAbi, "proposeEpochRoot", [epochId, root, cid, totalCreators, pRef95Scaled]);
    },

    async recordFreeCheckIns(addresses, day) {
      const { d } = need();
      return send(d.DailyCheckIn, DailyCheckInAbi, "recordFreeCheckIns", [addresses, day]);
    },

    async attestIdentity(creator, platform, idHash, proofHash) {
      if (!account || !d) throw new ChainError("NO_CHAIN", "attestor key / deployment not configured");
      const pid = PLATFORM_ID[platform];
      const digest = keccak256(
        encodeAbiParameters(
          [{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "uint8" }, { type: "bytes32" }, { type: "bytes32" }],
          [BigInt(d.chainId), d.IdentityRegistry, getAddress(creator), pid, idHash, proofHash],
        ),
      );
      const signature = await account.signMessage!({ message: { raw: digest } });
      const calldata = encodeFunctionData({ abi: IdentityRegistryAbi, functionName: "registerIdentity", args: [pid, idHash, proofHash, signature] });
      return { signature, calldata };
    },

    disputeCalldata(epochId, submissionHash, reasonCode, evidenceCid, bond) {
      return encodeFunctionData({ abi: DisputeModuleAbi, functionName: "openDispute", args: [epochId, submissionHash, reasonCode, evidenceCid, bond] });
    },

    async resolveDispute(disputeId, upheld, amendedRoot, amendedCid, attestation) {
      const { d } = need();
      const zero = "0x0000000000000000000000000000000000000000000000000000000000000000";
      return send(d.DisputeModule, DisputeModuleAbi, "resolveDispute", [disputeId, upheld, amendedRoot ?? zero, amendedCid, attestation]);
    },

    async finalizeEpoch(epochId) {
      const { d } = need();
      return send(d.EpochScoreRoot, EpochScoreRootAbi, "finalizeEpoch", [epochId]);
    },

    async hasAccess(gateId, user) {
      const { pub, d } = need();
      return (await pub.readContract({ address: d.AccessGate, abi: AccessGateAbi, functionName: "hasAccess", args: [gateId, user] })) as boolean;
    },

    async faucet(to, rlo, eth) {
      const { pub, wallet, d } = need();
      const txs: Hex[] = [];
      if (eth > 0n) {
        const h = await wallet.sendTransaction({ to, value: eth, account: account!, chain: chainDef });
        await pub.waitForTransactionReceipt({ hash: h });
        txs.push(h);
      }
      if (rlo > 0n) txs.push(await send(d.RloToken, RloTokenAbi, "transfer", [to, rlo]));
      return txs;
    },
  };
}
