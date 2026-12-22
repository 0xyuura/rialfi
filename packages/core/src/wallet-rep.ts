/**
 * Wallet reputation: an on-chain score (0–1000) for the creator's linked wallet, read from Ethereum and Base mainnet,
 * mapped to a points boost from 1.00× to 3.00×. Pure functions; the API reads the chain and stores one result per UTC day.
 *
 * Every input is public and read straight from a node, so anyone can check it:
 * - transactions the address has sent on Ethereum and on Base (its nonce),
 * - its ETH balance on both chains,
 * - whether it has a primary ENS name,
 * - whether it has been used on both chains.
 * Log scales keep the first transactions worth the most, so spamming thousands adds little. The top boost is
 * deliberately hard: 3.00× needs a score of 950, roughly 2,000 transactions on Ethereum, 1,000 on Base, 5 ETH held
 * and a primary ENS name.
 */

export interface WalletSignals {
  /** Transactions sent from the address on Ethereum mainnet (its nonce). */
  ethTxCount: number;
  /** Transactions sent from the address on Base mainnet (its nonce). */
  baseTxCount: number;
  /** ETH held on Ethereum and Base together, in ETH. */
  ethBalance: number;
  /** The address's primary ENS name, if it set one. */
  ensName: string | null;
}

export const WALLET_REP = {
  maxScore: 1000,
  parts: {
    /** Full marks at `full` transactions; log-scaled below that. */
    ethTx: { max: 350, full: 2000 },
    baseTx: { max: 300, full: 2000 },
    /** Full marks at `full` ETH across both chains; log-scaled below that. */
    balance: { max: 150, full: 5 },
    ens: { max: 150 },
    bothChains: { max: 50 },
  },
  /** The score is refreshed once per UTC day, at 00:00 UTC. */
  refreshHourUtc: 0,
  /** Score floor for each boost, highest first. */
  bands: [
    { min: 950, boost: 3.0 },
    { min: 780, boost: 2.5 },
    { min: 600, boost: 2.0 },
    { min: 450, boost: 1.75 },
    { min: 300, boost: 1.5 },
    { min: 150, boost: 1.25 },
    { min: 0, boost: 1.0 },
  ],
  maxBoost: 3.0,
} as const;

export type WalletRepPartKey = keyof typeof WALLET_REP.parts;

export interface WalletRepPart {
  key: WalletRepPartKey;
  points: number;
  max: number;
}

const logShare = (x: number, full: number) => Math.min(1, Math.log1p(Math.max(0, x)) / Math.log1p(full));

/** The score and what each signal added. Points are whole numbers and sum to the score. */
export function walletScore(s: WalletSignals): { score: number; parts: WalletRepPart[] } {
  const p = WALLET_REP.parts;
  const ethTxs = Math.max(0, Math.floor(s.ethTxCount));
  const baseTxs = Math.max(0, Math.floor(s.baseTxCount));
  const parts: WalletRepPart[] = [
    { key: "ethTx", points: Math.round(p.ethTx.max * logShare(ethTxs, p.ethTx.full)), max: p.ethTx.max },
    { key: "baseTx", points: Math.round(p.baseTx.max * logShare(baseTxs, p.baseTx.full)), max: p.baseTx.max },
    // Balance is measured in hundredths of an ETH so that 0.01 ETH already counts a little.
    { key: "balance", points: Math.round(p.balance.max * logShare(s.ethBalance * 100, p.balance.full * 100)), max: p.balance.max },
    { key: "ens", points: s.ensName ? p.ens.max : 0, max: p.ens.max },
    { key: "bothChains", points: ethTxs > 0 && baseTxs > 0 ? p.bothChains.max : 0, max: p.bothChains.max },
  ];
  const score = Math.min(WALLET_REP.maxScore, parts.reduce((a, x) => a + x.points, 0));
  return { score, parts };
}

/** The points boost for a score: 1.00× below 150, up to 3.00× at 950 and above. */
export function walletBoost(score: number): number {
  for (const b of WALLET_REP.bands) if (score >= b.min) return b.boost;
  return 1;
}

/** The score floor of the next boost up, or null at the top. */
export function nextWalletBand(score: number): { min: number; boost: number } | null {
  const up = [...WALLET_REP.bands].reverse().find((b) => b.min > score);
  return up ? { min: up.min, boost: up.boost } : null;
}

/** The UTC day a stored score belongs to (YYYY-MM-DD). A score is valid until the next 00:00 UTC. */
export function walletRepDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** When the next daily refresh happens: the coming 00:00 UTC. */
export function nextWalletRefresh(at: Date): Date {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + 1, WALLET_REP.refreshHourUtc));
  return d;
}
