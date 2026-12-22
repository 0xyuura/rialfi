/**
 * FarcasterAdapter — Hub / Snapchain HTTP API (v1).
 * Proof-of-control is cryptographic: the creator's Rialo wallet must appear in the FID's
 * verified addresses (signed by the FID custody key on-protocol).
 */
import type { CanonicalPost, Hex } from "../types";
import {
  AdapterError,
  RIALO_MENTION,
  evidence,
  finalize,
  getJson,
  safeUrl,
  type Fetcher,
  type ParsedPostUrl,
  type ProofRequest,
  type ProofResult,
  type SocialIngestionAdapter,
} from "./base";

const FARCASTER_TIME_ZERO = 1_609_459_200; // 2021-01-01T00:00:00Z

interface HubMessage {
  hash: string;
  data: {
    fid: number;
    timestamp: number;
    castAddBody?: { text: string; embeds?: Array<{ url?: string }>; parentUrl?: string; parentCastId?: { fid: number; hash: string } };
    verificationAddAddressBody?: { address: string };
    userDataBody?: { type: string; value: string };
  };
}

export class FarcasterAdapter implements SocialIngestionAdapter {
  readonly platform = "farcaster" as const;
  constructor(
    private readonly fetcher: Fetcher = fetch,
    private readonly hubUrl = "https://snapchain.farcaster.xyz:3381",
    private readonly rialoFid?: number,
  ) {}

  parseUrl(url: string): ParsedPostUrl | null {
    const raw = url.trim();
    const fidForm = /^fid:(\d+)\/(0x[0-9a-f]{40})$/i.exec(raw);
    if (fidForm) return { externalPostId: `${fidForm[1]}/${fidForm[2]!.toLowerCase()}`, handle: `fid:${fidForm[1]}`, canonicalUrl: raw.toLowerCase() };
    const u = safeUrl(raw);
    if (!u || !["farcaster.xyz", "www.farcaster.xyz", "warpcast.com", "www.warpcast.com"].includes(u.hostname.toLowerCase())) return null;
    const m = /^\/([a-z0-9][a-z0-9.-]{0,30})\/(0x[0-9a-f]{8,40})$/i.exec(u.pathname.replace(/\/$/, ""));
    if (!m) return null;
    return { externalPostId: m[2]!.toLowerCase(), handle: m[1]!.toLowerCase(), canonicalUrl: `https://farcaster.xyz/${m[1]!.toLowerCase()}/${m[2]!.toLowerCase()}` };
  }

  private async fidFor(handle: string): Promise<number> {
    if (handle.startsWith("fid:")) return Number(handle.slice(4));
    const r = await getJson<{ fid: number }>(this.fetcher, `${this.hubUrl}/v1/userNameProofByName?name=${encodeURIComponent(handle)}`);
    if (!r.fid) throw new AdapterError("NOT_FOUND", "Farcaster username not found");
    return r.fid;
  }

  async fetchPost(url: string): Promise<CanonicalPost> {
    const p = this.parseUrl(url);
    if (!p) throw new AdapterError("INVALID_URL", "A Farcaster link looks like https://farcaster.xyz/<username>/<0xhash>");
    const hash = p.externalPostId.split("/").pop()!;
    if (hash.length !== 42) throw new AdapterError("INVALID_URL", "Use the full cast hash (0x plus 40 characters): open the cast and copy its full link");
    const fid = await this.fidFor(p.handle!);
    const msg = await getJson<HubMessage>(this.fetcher, `${this.hubUrl}/v1/castById?fid=${fid}&hash=${hash}`);
    const body = msg.data.castAddBody;
    if (!body) throw new AdapterError("NOT_FOUND", "cast not found");
    const [likes, recasts, replies] = await Promise.all([
      getJson<{ messages: unknown[] }>(this.fetcher, `${this.hubUrl}/v1/reactionsByCast?target_fid=${fid}&target_hash=${hash}&reaction_type=1&pageSize=1000`),
      getJson<{ messages: unknown[] }>(this.fetcher, `${this.hubUrl}/v1/reactionsByCast?target_fid=${fid}&target_hash=${hash}&reaction_type=2&pageSize=1000`),
      getJson<{ messages: HubMessage[] }>(this.fetcher, `${this.hubUrl}/v1/castsByParent?fid=${fid}&hash=${hash}&pageSize=100`),
    ]);
    const media = (body.embeds ?? []).map((e) => e.url).filter((x): x is string => Boolean(x && /\.(png|jpe?g|gif|webp)(\?|$)|imagedelivery|imgur/i.test(x)));
    const inRialoChannel = /\/rialo\b/i.test(body.parentUrl ?? "");
    return finalize({
      platform: "farcaster",
      externalPostId: `${fid}/${hash}`,
      canonicalUrl: p.canonicalUrl,
      authorPlatformUserId: String(fid),
      authorHandle: p.handle!.startsWith("fid:") ? p.handle! : p.handle!,
      text: body.text,
      postedAt: new Date((FARCASTER_TIME_ZERO + msg.data.timestamp) * 1000),
      mediaUrls: media,
      mediaDescriptions: media.map(() => "image embed (no alt text on Farcaster)"),
      hasOriginalMedia: media.length > 0,
      isThread: Boolean(body.parentCastId),
      engagement: {
        likes: likes.messages?.length ?? 0,
        reposts: recasts.messages?.length ?? 0,
        replies: replies.messages?.length ?? 0,
        impressions: 0,
      },
      repliesSample: (replies.messages ?? []).map((m) => m.data.castAddBody?.text ?? "").filter(Boolean).slice(0, 10),
      mentionsRialo: RIALO_MENTION.test(body.text) || inRialoChannel || (this.rialoFid !== undefined && /rialo/i.test(body.text)),
    });
  }

  async verifyProofOfControl(req: ProofRequest): Promise<ProofResult> {
    if (!req.walletAddress) throw new AdapterError("PROOF_FAILED", "a wallet address is required to verify Farcaster");
    const fid = await this.fidFor(req.handle.replace(/^@/, "").toLowerCase());
    const v = await getJson<{ messages: HubMessage[] }>(this.fetcher, `${this.hubUrl}/v1/verificationsByFid?fid=${fid}`);
    const addrs = (v.messages ?? []).map((m) => m.data.verificationAddAddressBody?.address?.toLowerCase()).filter(Boolean);
    const ok = addrs.includes((req.walletAddress as Hex).toLowerCase());
    return {
      verified: ok,
      platformUserId: String(fid),
      handle: req.handle.replace(/^@/, ""),
      proofMethod: "farcaster_fid_sig",
      evidenceHash: evidence("farcaster", String(fid), req.walletAddress.toLowerCase()),
      reason: ok ? undefined : "This wallet is not in the Farcaster account's Verified Addresses yet (Settings → Verified Addresses)",
    };
  }
}
