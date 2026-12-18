/**
 * $RLO economics (blueprint §2): refundable quality deposit, boosted check-in, refresh fee, dispute bond.
 * All amounts are atto-RLO (1e18) bigints; must stay in lock-step with contracts/src/*.sol defaults.
 */

export const RLO_DECIMALS = 18;
export const ONE_RLO = 10n ** 18n;

export const RLO_CONFIG = {
  baseSubmitFee: 5n * ONE_RLO,
  boostedDiscountBps: 5000n,
  passRefundBps: 8000n, // 80% back to the creator, 20% to treasury (AI inference costs)
  slopBurnBps: 5000n, // 50% burned, 50% to dispute/treasury pool
  refreshFee: 1n * ONE_RLO,
  refreshFreeFromTier: 3,
  checkinStake: 1n * ONE_RLO,
  milestoneRefundBps: 10000n, // day-7: 100% of the week's held boosted stake back
  forfeitPoolBps: 8000n, // broken streak: 80% community consistency pool / 20% treasury
  disputeBond: 10n * ONE_RLO,
} as const;

/**
 * In-app $RLO balance (used whenever no chain is connected, which is how RialFi runs today).
 * The balance is the sum of the creator's rlo_ledger entries.
 */
export const RLO_BALANCE = {
  /** Once per X account and once per wallet, on the first Sign in with X. */
  welcomeGrant: 500n * ONE_RLO,
  /** Daily check-in reward, a whole number of $RLO drawn uniformly from this range (inclusive). */
  checkinRewardMin: 1,
  checkinRewardMax: 10,
  /** Flat fee per scored submission. Not refunded. */
  submitFee: 120n * ONE_RLO,
} as const;

const BPS = 10_000n;

export interface SubmissionQuote {
  depositAtto: bigint;
  usesFreeVoucher: boolean;
  discountAppliedPct: number;
}

export function quoteSubmission(opts: { freeVouchers: number; boostedToday: boolean }): SubmissionQuote {
  if (opts.freeVouchers > 0) return { depositAtto: 0n, usesFreeVoucher: true, discountAppliedPct: 100 };
  if (opts.boostedToday) {
    return {
      depositAtto: (RLO_CONFIG.baseSubmitFee * (BPS - RLO_CONFIG.boostedDiscountBps)) / BPS,
      usesFreeVoucher: false,
      discountAppliedPct: Number(RLO_CONFIG.boostedDiscountBps) / 100,
    };
  }
  return { depositAtto: RLO_CONFIG.baseSubmitFee, usesFreeVoucher: false, discountAppliedPct: 0 };
}

export interface Settlement {
  refundToCreator: bigint;
  toTreasury: bigint;
  burned: bigint;
  toDisputePool: bigint;
}

/** Mirrors SubmissionFeeEscrow.settleSubmissionDeposit (rounding: remainder goes to treasury/pool). */
export function settleDeposit(amount: bigint, passedGates: boolean): Settlement {
  if (passedGates) {
    const refund = (amount * RLO_CONFIG.passRefundBps) / BPS;
    return { refundToCreator: refund, toTreasury: amount - refund, burned: 0n, toDisputePool: 0n };
  }
  const burned = (amount * RLO_CONFIG.slopBurnBps) / BPS;
  return { refundToCreator: 0n, toTreasury: 0n, burned, toDisputePool: amount - burned };
}

export function refreshFee(tier: number): bigint {
  return tier >= RLO_CONFIG.refreshFreeFromTier ? 0n : RLO_CONFIG.refreshFee;
}

export function formatRlo(atto: bigint, maxFrac = 2): string {
  const neg = atto < 0n;
  const a = neg ? -atto : atto;
  const whole = a / ONE_RLO;
  const frac = a % ONE_RLO;
  let fs = frac.toString().padStart(18, "0").slice(0, maxFrac).replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toString()}${fs ? "." + fs : ""}`;
}

export function parseRlo(s: string): bigint {
  const [w, f = ""] = s.trim().split(".");
  if (!/^\d+$/.test(w ?? "") || !/^\d*$/.test(f) || f.length > 18) throw new Error(`invalid RLO amount: ${s}`);
  return BigInt(w!) * ONE_RLO + BigInt(f.padEnd(18, "0") || "0");
}
