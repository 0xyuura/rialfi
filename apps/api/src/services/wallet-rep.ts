/**
 * Wallet reputation (packages/core/src/wallet-rep.ts): reads the creator's linked wallet on Ethereum and Base mainnet,
 * scores it 0–1000 and turns the score into a points boost from 1.00× to 3.00×.
 *
 * One stored result per wallet per UTC day. The first read after 00:00 UTC (07:00 WIB) replaces yesterday's,
 * whether it comes from the worker pass, a profile view or a post being scored. When the chain cannot be read,
 * the last good score stays in use and the failure is recorded; a wallet that was never read gets 1.00×.
 */
import { createPublicClient, formatEther, http, isAddress, type Address } from "viem";
import { base, mainnet } from "viem/chains";
import { WALLET_REP, nextWalletBand, nextWalletRefresh, walletBoost, walletRepDay, walletScore, type WalletRepPart, type WalletSignals } from "@rialfi/core";
import type { Config } from "../config";
import { ApiError, type Ctx } from "../context";
import { many, one } from "../db";
import type { Session } from "./auth";

const READ_TIMEOUT_MS = 8_000;

/** Reads nonce, balance and the primary ENS name from public mainnet nodes. */
export function createWalletReader(cfg: Config): Ctx["walletReader"] {
  const eth = createPublicClient({ chain: mainnet, transport: http(cfg.walletRep.ethRpcUrl, { timeout: READ_TIMEOUT_MS, retryCount: 1 }) });
  const bas = createPublicClient({ chain: base, transport: http(cfg.walletRep.baseRpcUrl, { timeout: READ_TIMEOUT_MS, retryCount: 1 }) });
  return async (address) => {
    const a = address as Address;
    const [ethTxCount, baseTxCount, ethBal, baseBal, ensName] = await Promise.all([
      eth.getTransactionCount({ address: a }),
      bas.getTransactionCount({ address: a }),
      eth.getBalance({ address: a }),
      bas.getBalance({ address: a }),
      // A missing reverse record is normal; only a failed node call should fail the read.
      eth.getEnsName({ address: a }).catch((e: Error) => {
        if (/reverse|resolver|not found|ContractFunctionZeroData|returned no data/i.test(`${e.name} ${e.message}`)) return null;
        throw e;
      }),
    ]);
    return { ethTxCount, baseTxCount, ethBalance: Number(formatEther(ethBal + baseBal)), ensName: ensName ?? null };
  };
}

interface Row {
  address: string;
  utc_day: string;
  score: number;
  boost: string;
  signals: WalletSignals;
  parts: WalletRepPart[];
  fetched_at: Date;
  last_error: string | null;
  error_at: Date | null;
}

const SELECT = `SELECT address, to_char(utc_day,'YYYY-MM-DD') AS utc_day, score, boost::text AS boost, signals, parts, fetched_at, last_error, error_at FROM wallet_reputation`;

/** In-flight reads, so a profile view and a scoring pass for the same wallet share one chain read. */
const inflight = new Map<string, Promise<Row | null>>();

async function stored(ctx: Ctx, address: string) {
  return one<Row>(ctx.db, `${SELECT} WHERE address=$1`, [address]);
}

async function readAndStore(ctx: Ctx, address: string, day: string): Promise<Row | null> {
  try {
    const signals = await ctx.walletReader(address);
    const { score, parts } = walletScore(signals);
    const boost = walletBoost(score);
    return await one<Row>(
      ctx.db,
      `INSERT INTO wallet_reputation (address, utc_day, score, boost, signals, parts, fetched_at, last_error, error_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, NULL)
       ON CONFLICT (address) DO UPDATE SET utc_day=EXCLUDED.utc_day, score=EXCLUDED.score, boost=EXCLUDED.boost, signals=EXCLUDED.signals,
         parts=EXCLUDED.parts, fetched_at=EXCLUDED.fetched_at, last_error=NULL, error_at=NULL
       RETURNING address, to_char(utc_day,'YYYY-MM-DD') AS utc_day, score, boost::text AS boost, signals, parts, fetched_at, last_error, error_at`,
      [address, day, score, boost.toFixed(2), JSON.stringify(signals), JSON.stringify(parts), ctx.now()],
    );
  } catch (e) {
    const msg = ((e as { shortMessage?: string }).shortMessage ?? (e as Error).message ?? "read failed").slice(0, 300);
    // Keep the last good score; only note the failure. Retried on the next pass.
    await ctx.db.query("UPDATE wallet_reputation SET last_error=$2, error_at=$3 WHERE address=$1", [address, msg, ctx.now()]);
    return stored(ctx, address);
  }
}

/**
 * Today's score for a wallet: the stored one when it was read this UTC day, otherwise a fresh read.
 * Failed reads are not retried more than once a minute per wallet.
 */
export async function walletReputationRow(ctx: Ctx, rawAddress: string): Promise<Row | null> {
  if (!isAddress(rawAddress)) return null;
  const address = rawAddress.toLowerCase();
  const day = walletRepDay(ctx.now());
  const have = await stored(ctx, address);
  if (!ctx.cfg.walletRep.enabled) return have;
  if (have?.utc_day === day) return have;
  if (have?.error_at && ctx.now().getTime() - new Date(have.error_at).getTime() < 60_000) return have;
  const key = `${address}:${day}`;
  let p = inflight.get(key);
  if (!p) {
    p = readAndStore(ctx, address, day).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

/** The boost a post scored now gets: today's score, or the last good one if the chain cannot be read, else 1.00×. */
export async function boostForScoring(ctx: Ctx, address: string): Promise<number> {
  const r = await walletReputationRow(ctx, address).catch(() => null);
  return r ? Number(r.boost) : 1;
}

/** What a profile shows: score, boost, each signal with its reading, and when the score refreshes. */
export function presentWalletReputation(ctx: Ctx, r: Row | null, extraPoints?: number) {
  const now = ctx.now();
  const bands = WALLET_REP.bands.map((b) => ({ min: b.min, boost: b.boost })).reverse();
  if (!r)
    return { available: false as const, score: 0, maxScore: WALLET_REP.maxScore, boost: 1, maxBoost: WALLET_REP.maxBoost, bands, nextRefreshAt: nextWalletRefresh(now).toISOString(), extraPoints: extraPoints ?? 0 };
  const s = r.signals;
  const reading: Record<string, string> = {
    ethTx: `${s.ethTxCount.toLocaleString("en-US")} sent`,
    baseTx: `${s.baseTxCount.toLocaleString("en-US")} sent`,
    balance: `${s.ethBalance < 0.0001 && s.ethBalance > 0 ? "<0.0001" : s.ethBalance.toFixed(4)} ETH`,
    ens: s.ensName ?? "None set",
    bothChains: s.ethTxCount > 0 && s.baseTxCount > 0 ? "Yes" : "No",
  };
  return {
    available: true as const,
    score: r.score,
    maxScore: WALLET_REP.maxScore,
    boost: Number(r.boost),
    maxBoost: WALLET_REP.maxBoost,
    next: nextWalletBand(r.score),
    bands,
    parts: r.parts.map((p) => ({ ...p, reading: reading[p.key] ?? "" })),
    signals: s,
    /** The UTC day this score is for and when it was read. */
    day: r.utc_day,
    readAt: new Date(r.fetched_at).toISOString(),
    /** True when today's read failed and an older score is shown. */
    stale: r.utc_day !== walletRepDay(now),
    nextRefreshAt: nextWalletRefresh(now).toISOString(),
    extraPoints: extraPoints ?? 0,
  };
}

/** Points the boost has added across a creator's counted posts. */
export async function boostExtraPoints(ctx: Ctx, creatorId: string, counted: string): Promise<number> {
  const r = await one<{ extra: number }>(
    ctx.db,
    `SELECT COALESCE(SUM(final_points - COALESCE(base_points, final_points)), 0)::float8 AS extra FROM submissions WHERE creator_id=$1 AND status IN ${counted}`,
    [creatorId],
  );
  return Math.round((r?.extra ?? 0) * 10) / 10;
}

export async function myWalletReputation(ctx: Ctx, sess: Session) {
  const c = await one<{ a: string }>(ctx.db, "SELECT rialo_address AS a FROM creators WHERE id=$1", [sess.creatorId]);
  if (!c) throw new ApiError(404, "NOT_FOUND", "creator not found");
  return presentWalletReputation(ctx, await walletReputationRow(ctx, c.a));
}

/**
 * Worker step: brings stale scores up to today for wallets of creators who are active, a few per pass,
 * so the daily refresh after 00:00 UTC spreads over the passes that follow.
 */
export async function refreshStaleWalletReputations(ctx: Ctx, limit = 5, log: (m: string) => void = () => {}) {
  if (!ctx.cfg.walletRep.enabled) return 0;
  const day = walletRepDay(ctx.now());
  const rows = await many<{ a: string }>(
    ctx.db,
    `SELECT lower(c.rialo_address) AS a FROM creators c LEFT JOIN wallet_reputation w ON w.address=lower(c.rialo_address)
     WHERE NOT c.is_suspended AND (w.address IS NULL OR w.utc_day < $1) AND (w.error_at IS NULL OR w.error_at < $2)
     ORDER BY w.utc_day NULLS FIRST LIMIT $3`,
    [day, new Date(ctx.now().getTime() - 60_000), limit],
  );
  let n = 0;
  for (const r of rows) {
    const got = await walletReputationRow(ctx, r.a);
    if (got?.utc_day === day) n++;
  }
  if (n) log(`refreshed ${n} wallet reputation score(s) for ${day}`);
  return n;
}
