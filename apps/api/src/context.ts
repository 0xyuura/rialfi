import { createAdapters, localEmbedding, type SocialIngestionAdapter, type SocialPlatform, type WalletSignals } from "@rialfi/core";
import type { Config } from "./config";
import type { Db } from "./db";
import type { Chain } from "./chain";
import type { Panel } from "./evaluators/index";

export type Embedder = (text: string) => Promise<number[]>;

export interface Ctx {
  db: Db;
  cfg: Config;
  chain: Chain;
  panel: Panel;
  adapters: Record<SocialPlatform, SocialIngestionAdapter>;
  embed: Embedder;
  now: () => Date;
  /** Outbound HTTP for X sign-in (token exchange, users/me); tests swap it for a stub. */
  http: typeof fetch;
  /** Reads a wallet's public on-chain signals from Ethereum and Base mainnet; tests swap it for a stub. */
  walletReader: (address: string) => Promise<WalletSignals>;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** OpenAI text-embedding-3-small (1536-d) when keyed, else the deterministic local embedding. */
export function createEmbedder(env = process.env): Embedder {
  const key = env.OPENAI_API_KEY;
  if (!key) return async (t) => localEmbedding(t);
  return async (text) => {
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: "text-embedding-3-small", input: text.slice(0, 8000) }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`embedding HTTP ${res.status}`);
    const j = (await res.json()) as { data: Array<{ embedding: number[] }> };
    return j.data[0]!.embedding;
  };
}

export function defaultAdapters(cfg: Config) {
  return createAdapters({ farcasterHubUrl: cfg.farcasterHubUrl });
}
