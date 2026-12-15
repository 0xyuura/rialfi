import { keccak256, toHex } from "viem";
import type { CanonicalPost, Hex, SocialPlatform } from "../types";

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

export interface ParsedPostUrl {
  externalPostId: string;
  handle: string | null;
  canonicalUrl: string;
}

export interface ProofRequest {
  /** Short code RialFi issued via POST /v1/identities/challenge. */
  challengeCode: string;
  handle: string;
  /** X / Threads: URL of a public verification post that contains the code. */
  proofUrl?: string;
  /** Farcaster: the Rialo wallet that must appear in the FID's verified addresses. */
  walletAddress?: Hex;
}

export interface ProofResult {
  verified: boolean;
  platformUserId: string;
  handle: string;
  proofMethod: string;
  evidenceHash: Hex;
  reason?: string;
}

export interface AdapterContext {
  /** Per-creator OAuth token, only for adapters that require one (Threads). */
  accessToken?: string;
}

/** One interface for every social channel (spec §1.3). */
export interface SocialIngestionAdapter {
  readonly platform: SocialPlatform;
  /** Parse and canonicalise a pasted URL; null when the URL does not belong to this platform. */
  parseUrl(url: string): ParsedPostUrl | null;
  /** Fetch a public snapshot of the post and normalise it. */
  fetchPost(url: string, ctx?: AdapterContext): Promise<CanonicalPost>;
  /** One-time proof that the creator controls the social account. */
  verifyProofOfControl(req: ProofRequest, ctx?: AdapterContext): Promise<ProofResult>;
}

export class AdapterError extends Error {
  constructor(
    readonly code: "INVALID_URL" | "NOT_FOUND" | "UPSTREAM_ERROR" | "UNAVAILABLE" | "PROOF_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "AdapterError";
  }
}

export const RIALO_MENTION = /(^|[^\w])@rialo(hq)?\b/i;

export function snapshotHash(p: Omit<CanonicalPost, "contentHash">): Hex {
  return keccak256(
    toHex(
      JSON.stringify({
        platform: p.platform,
        id: p.externalPostId,
        author: p.authorPlatformUserId,
        text: p.text,
        postedAt: p.postedAt.toISOString(),
        media: p.mediaUrls,
      }),
    ),
  );
}

export function finalize(p: Omit<CanonicalPost, "contentHash">): CanonicalPost {
  return { ...p, contentHash: snapshotHash(p) };
}

export async function getJson<T>(fetcher: Fetcher, url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetcher(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(10_000), headers: { accept: "application/json", ...(init?.headers ?? {}) } });
  } catch (e) {
    throw new AdapterError("UPSTREAM_ERROR", `fetch failed: ${(e as Error).message}`);
  }
  if (res.status === 404) throw new AdapterError("NOT_FOUND", "post not found or not public");
  if (!res.ok) throw new AdapterError("UPSTREAM_ERROR", `upstream HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function safeUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
}

export function evidence(...parts: string[]): Hex {
  return keccak256(toHex(parts.join("|")));
}
