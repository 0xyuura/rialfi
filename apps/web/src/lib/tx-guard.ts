import { decodeFunctionData, encodeFunctionData, getAddress, isAddress, maxUint256, type Abi, type Address, type Hex } from "viem";
import { AccessGateAbi, CampaignVaultAbi, DailyCheckInAbi, DisputeModuleAbi, IdentityRegistryAbi, ReputationPassportAbi, RLO_BALANCE, RLO_CONFIG, RloTokenAbi, SubmissionFeeEscrowAbi } from "@rialfi/core/client";

/**
 * Transaction guard: the last check before any request reaches the wallet.
 *
 * The contract addresses are pinned into this build from contracts/deployments at build time, so a
 * tampered API response, a hijacked config or an injected script cannot point a wallet prompt at another
 * contract. Every transaction must target a pinned RialFi contract and call a function in its ABI. The
 * $RLO token is held to two moves: a fee transfer to the treasury and an approval to a RialFi contract,
 * each capped at the amount RialFi charges. There is never an unlimited approval and never a permit.
 */

type ContractName = "RloToken" | "IdentityRegistry" | "ScoreRoot" | "ReputationPassport" | "AccessGate" | "CampaignVault" | "DisputeModule" | "DailyCheckIn" | "SubmissionFeeEscrow" | "Treasury";
type Pinned = Partial<Record<ContractName, string>> & { chainId: number };

const PINNED: Record<string, Pinned> = (() => {
  try {
    return JSON.parse(process.env.NEXT_PUBLIC_PINNED_CONTRACTS ?? "{}") as Record<string, Pinned>;
  } catch {
    return {};
  }
})();

const ABIS: Partial<Record<ContractName, Abi>> = {
  RloToken: RloTokenAbi as Abi,
  IdentityRegistry: IdentityRegistryAbi as Abi,
  ReputationPassport: ReputationPassportAbi as Abi,
  AccessGate: AccessGateAbi as Abi,
  CampaignVault: CampaignVaultAbi as Abi,
  DisputeModule: DisputeModuleAbi as Abi,
  DailyCheckIn: DailyCheckInAbi as Abi,
  SubmissionFeeEscrow: SubmissionFeeEscrowAbi as Abi,
};

/** Contracts a creator may approve $RLO to, with the most each may take. */
const SPEND_CAP: Partial<Record<ContractName, bigint>> = {
  DisputeModule: RLO_CONFIG.disputeBond,
};
/** The most one $RLO transfer to the treasury may move: the flat submission fee. */
const TREASURY_CAP = RLO_BALANCE.submitFee;

export class TxBlocked extends Error {
  constructor(reason: string) {
    super(`Blocked for your safety: ${reason} Nothing was sent to your wallet.`);
  }
}

const same = (a: string | undefined | null, b: string | undefined | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function pinnedFor(chainId: number | undefined | null): Pinned | null {
  return chainId ? (PINNED[String(chainId)] ?? null) : null;
}

/** The server's contract list must match this build's pinned list, address for address. */
export function checkChainConfig(chain: Record<string, unknown> | null | undefined): Pinned {
  const chainId = Number(chain?.chainId);
  const pin = pinnedFor(chainId);
  if (!chain || !pin) throw new TxBlocked(`this build of RialFi has no contracts pinned for chain ${chainId || "unknown"}.`);
  for (const [name, addr] of Object.entries(pin)) {
    if (name === "chainId") continue;
    const served = name === "Treasury" ? ((chain.treasury as string) ?? (chain.Treasury as string)) : (chain[name] as string);
    if (served && !same(served, addr as string)) throw new TxBlocked(`the server named a different ${name} contract than the one this build trusts.`);
  }
  return pin;
}

function nameOf(pin: Pinned, address: string): ContractName | null {
  for (const [name, addr] of Object.entries(pin)) if (name !== "chainId" && same(addr as string, address)) return name as ContractName;
  return null;
}

/** Checks one transaction. Returns the calldata to send, built from the checked call. */
export interface CheckedCall {
  to: Address;
  data: Hex;
  abi: Abi;
  functionName: string;
  args: readonly unknown[];
}

export function guardCall(pin: Pinned, to: string, call: { functionName?: string; args?: readonly unknown[]; data?: Hex; value?: bigint }): CheckedCall {
  if (!isAddress(to)) throw new TxBlocked("the destination is not a valid address.");
  const target = nameOf(pin, to);
  if (!target || target === "Treasury") throw new TxBlocked("the destination is not a RialFi contract.");
  if (call.value && call.value > 0n) throw new TxBlocked("RialFi transactions never send ETH.");
  const abi = ABIS[target];
  if (!abi) throw new TxBlocked(`${target} takes no transactions from creators.`);

  // Decode against our own ABI: the request must be a real function of that contract.
  let functionName: string;
  let args: readonly unknown[];
  try {
    const data = call.data ?? encodeFunctionData({ abi, functionName: call.functionName!, args: (call.args ?? []) as never });
    const d = decodeFunctionData({ abi, data });
    functionName = d.functionName;
    args = (d.args ?? []) as readonly unknown[];
  } catch {
    throw new TxBlocked(`the request is not a known ${target} function.`);
  }
  if (call.functionName && call.functionName !== functionName) throw new TxBlocked("the request does not match its own calldata.");

  if (target === "RloToken") {
    if (functionName === "approve") {
      const [spender, amount] = args as [string, bigint];
      const spenderName = nameOf(pin, spender);
      const cap = spenderName ? SPEND_CAP[spenderName] : undefined;
      if (!spenderName || cap === undefined) throw new TxBlocked("the approval is for an address RialFi never asks you to approve.");
      if (amount >= maxUint256 / 2n) throw new TxBlocked("RialFi never asks for an unlimited approval.");
      if (amount > cap) throw new TxBlocked(`the approval is larger than RialFi charges for this (${cap / 10n ** 18n} $RLO).`);
    } else if (functionName === "transfer") {
      const [recipient, amount] = args as [string, bigint];
      if (!same(recipient, pin.Treasury)) throw new TxBlocked("the transfer goes to an address that is not the RialFi treasury.");
      if (amount > TREASURY_CAP) throw new TxBlocked(`the transfer is larger than the submission fee (${TREASURY_CAP / 10n ** 18n} $RLO).`);
    } else {
      throw new TxBlocked(`RialFi never asks you to call ${functionName} on the $RLO token.`);
    }
  }
  return { to: getAddress(to), data: encodeFunctionData({ abi, functionName, args: args as never }), abi, functionName, args };
}
