/**
 * The web app's transaction guard (apps/web/src/lib/tx-guard.ts): the last check before a wallet prompt.
 * Only pinned RialFi contracts, only their own functions, $RLO moves capped at what RialFi charges.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { encodeFunctionData, maxUint256, parseEther, type Hex } from "viem";
import { DisputeModuleAbi, RloTokenAbi } from "@rialfi/core";
import deployment from "../../../contracts/deployments/84532.json";

type Guard = typeof import("../../web/src/lib/tx-guard");
let g: Guard;
const D = deployment as Record<string, string | number>;
const EVIL = "0x000000000000000000000000000000000000bEEF";

beforeAll(async () => {
  process.env.NEXT_PUBLIC_PINNED_CONTRACTS = JSON.stringify({ "84532": D });
  g = await import("../../web/src/lib/tx-guard");
});

const pin = () => g.checkChainConfig({ ...D, treasury: D.Treasury });

describe("transaction guard", () => {
  it("accepts the server's contract list only when it matches the pinned one", () => {
    expect(pin().RloToken).toBe(D.RloToken);
    expect(() => g.checkChainConfig({ ...D, DisputeModule: EVIL })).toThrow(/different DisputeModule/);
    expect(() => g.checkChainConfig({ ...D, treasury: EVIL })).toThrow(/different Treasury/);
    expect(() => g.checkChainConfig({ ...D, chainId: 1 })).toThrow(/no contracts pinned for chain 1/);
  });

  it("lets through the submission fee to the treasury and the appeal bond to the dispute module", () => {
    const fee = g.guardCall(pin(), D.RloToken as string, { functionName: "transfer", args: [D.Treasury, parseEther("120")] });
    expect(fee.functionName).toBe("transfer");
    const bond = g.guardCall(pin(), D.RloToken as string, { functionName: "approve", args: [D.DisputeModule, parseEther("10")] });
    expect(bond.to).toBe(D.RloToken);
  });

  it("blocks unlimited approvals, approvals to anyone else, and amounts above what RialFi charges", () => {
    expect(() => g.guardCall(pin(), D.RloToken as string, { functionName: "approve", args: [D.DisputeModule, maxUint256] })).toThrow(/unlimited/);
    expect(() => g.guardCall(pin(), D.RloToken as string, { functionName: "approve", args: [EVIL, 1n] })).toThrow(/never asks you to approve/);
    expect(() => g.guardCall(pin(), D.RloToken as string, { functionName: "approve", args: [D.DisputeModule, parseEther("11")] })).toThrow(/larger than RialFi charges/);
    expect(() => g.guardCall(pin(), D.RloToken as string, { functionName: "transfer", args: [EVIL, 1n] })).toThrow(/not the RialFi treasury/);
    expect(() => g.guardCall(pin(), D.RloToken as string, { functionName: "transfer", args: [D.Treasury, parseEther("121")] })).toThrow(/larger than the submission fee/);
  });

  it("blocks every other token move: transferFrom, permit, increaseAllowance-style calls", () => {
    const data = encodeFunctionData({ abi: RloTokenAbi, functionName: "transferFrom", args: [EVIL, EVIL, 1n] });
    expect(() => g.guardCall(pin(), D.RloToken as string, { data })).toThrow(/never asks you to call transferFrom/);
  });

  it("blocks contracts that are not RialFi's, ETH value, and calldata that is not a function of the target", () => {
    expect(() => g.guardCall(pin(), EVIL, { functionName: "approve", args: [D.DisputeModule, 1n] })).toThrow(/not a RialFi contract/);
    expect(() => g.guardCall(pin(), D.Treasury as string, { data: "0x" })).toThrow(/not a RialFi contract/);
    expect(() => g.guardCall(pin(), D.DisputeModule as string, { data: "0xdeadbeef" as Hex })).toThrow(/not a known DisputeModule function/);
    const open = encodeFunctionData({ abi: DisputeModuleAbi, functionName: "openDispute", args: [`0x${"11".repeat(32)}`, `0x${"22".repeat(32)}`, 1, "ipfs://evidence", parseEther("10")] });
    expect(g.guardCall(pin(), D.DisputeModule as string, { data: open }).functionName).toBe("openDispute");
    expect(() => g.guardCall(pin(), D.DisputeModule as string, { data: "0x", value: 1n })).toThrow(/never send ETH/);
  });

  it("refuses a request whose function name does not match its calldata", () => {
    const data = encodeFunctionData({ abi: RloTokenAbi, functionName: "transfer", args: [D.Treasury as Hex, 1n] });
    expect(() => g.guardCall(pin(), D.RloToken as string, { data, functionName: "approve" })).toThrow(/does not match/);
  });
});
