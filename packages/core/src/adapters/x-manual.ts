/**
 * XManualAdapter — Jan 2026 X policy compliant ingestion (spec §1.2).
 * No X Developer API, no OAuth: the creator pastes a permalink, we snapshot the PUBLIC embed
 * (syndication JSON, falling back to oEmbed HTML) and hash it. Proof-of-control is a one-time
 * public verification post containing the challenge code.
 */
import type { CanonicalPost } from "../types";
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

const HOSTS = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com", "mobile.x.com"]);

interface SyndicationTweet {
  id_str: string;
  text: string;
  created_at: string;
  favorite_count?: number;
  conversation_count?: number;
  retweet_count?: number;
  quote_count?: number;
  user: { id_str: string; screen_name: string };
  mediaDetails?: Array<{ media_url_https: string; ext_alt_text?: string; type?: string }>;
  in_reply_to_status_id_str?: string;
  self_thread?: { id_str: string };
  quoted_tweet?: { id_str: string; user?: { screen_name?: string } };
  entities?: { urls?: Array<{ expanded_url?: string; url?: string }> };
}

interface OEmbed {
  author_name: string;
  author_url: string;
  html: string;
}

export function syndicationToken(id: string): string {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&mdash;/g, "—")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

export class XManualAdapter implements SocialIngestionAdapter {
  readonly platform = "x_manual" as const;
  constructor(private readonly fetcher: Fetcher = fetch) {}

  parseUrl(url: string): ParsedPostUrl | null {
    const u = safeUrl(url);
    if (!u || !HOSTS.has(u.hostname.toLowerCase())) return null;
    const m = /^\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{5,25})/.exec(u.pathname);
    if (!m) return null;
    return { externalPostId: m[2]!, handle: m[1]!, canonicalUrl: `https://x.com/${m[1]}/status/${m[2]}` };
  }

  async fetchPost(url: string): Promise<CanonicalPost> {
    const parsed = this.parseUrl(url);
    if (!parsed) throw new AdapterError("INVALID_URL", "An X link looks like https://x.com/<handle>/status/<id>");
    try {
      return await this.fromSyndication(parsed);
    } catch {
      // syndication 404s are not authoritative (age-gated, rate-limited…); oEmbed decides.
      return this.fromOEmbed(parsed);
    }
  }

  private async fromSyndication(p: ParsedPostUrl): Promise<CanonicalPost> {
    const t = await getJson<SyndicationTweet>(
      this.fetcher,
      `https://cdn.syndication.twimg.com/tweet-result?id=${p.externalPostId}&lang=en&token=${syndicationToken(p.externalPostId)}`,
    );
    if (!t?.id_str) throw new AdapterError("NOT_FOUND", "post not found or not public");
    const media = t.mediaDetails ?? [];
    return finalize({
      platform: "x_manual",
      externalPostId: t.id_str,
      canonicalUrl: `https://x.com/${t.user.screen_name}/status/${t.id_str}`,
      authorPlatformUserId: t.user.id_str,
      authorHandle: t.user.screen_name,
      text: t.text,
      postedAt: new Date(t.created_at),
      mediaUrls: media.map((m) => m.media_url_https),
      mediaDescriptions: media.map((m) => m.ext_alt_text ?? `${m.type ?? "media"} (no alt text)`),
      hasOriginalMedia: media.length > 0,
      isThread: Boolean(t.self_thread || t.in_reply_to_status_id_str),
      engagement: {
        likes: t.favorite_count ?? 0,
        reposts: (t.retweet_count ?? 0) + (t.quote_count ?? 0),
        replies: t.conversation_count ?? 0,
        impressions: 0, // not exposed publicly; refresh-after-72h can add it via TEE snapshot
      },
      repliesSample: [],
      quotedPostId: t.quoted_tweet?.id_str,
      quotedAuthor: t.quoted_tweet?.user?.screen_name,
      links: (t.entities?.urls ?? []).map((u) => u.expanded_url ?? u.url ?? "").filter(Boolean),
      replyToPostId: t.in_reply_to_status_id_str,
      mentionsRialo: RIALO_MENTION.test(t.text),
    });
  }

  private async fromOEmbed(p: ParsedPostUrl): Promise<CanonicalPost> {
    const o = await getJson<OEmbed>(this.fetcher, `https://publish.twitter.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(p.canonicalUrl)}`);
    const para = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(o.html)?.[1] ?? "";
    const text = decodeEntities(para.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).trim();
    const dateText = [...o.html.matchAll(/<a[^>]*>([^<]+)<\/a>/gi)].pop()?.[1];
    const posted = dateText ? new Date(dateText) : new Date();
    const handle = o.author_url.split("/").pop() ?? p.handle ?? "";
    return finalize({
      platform: "x_manual",
      externalPostId: p.externalPostId,
      canonicalUrl: p.canonicalUrl,
      authorPlatformUserId: handle.toLowerCase(),
      authorHandle: handle,
      text,
      postedAt: Number.isNaN(posted.getTime()) ? new Date() : posted,
      mediaUrls: [],
      mediaDescriptions: /pic\.twitter\.com/.test(text) ? ["image attached (no alt text in oEmbed)"] : [],
      hasOriginalMedia: /pic\.twitter\.com/.test(text),
      isThread: false,
      engagement: { likes: 0, reposts: 0, replies: 0, impressions: 0 },
      repliesSample: [],
      // oEmbed has no reply/quote metadata; a quote still shows the quoted link in the text.
      quotedPostId: /(?:x|twitter)\.com\/\w{1,15}\/status\/(\d{5,25})/i.exec(para)?.[1],
      quotedAuthor: /(?:x|twitter)\.com\/(\w{1,15})\/status\/\d{5,25}/i.exec(para)?.[1],
      mentionsRialo: RIALO_MENTION.test(text),
    });
  }

  async verifyProofOfControl(req: ProofRequest): Promise<ProofResult> {
    if (!req.proofUrl) throw new AdapterError("PROOF_FAILED", "Paste the link to the X post that contains your code");
    const post = await this.fetchPost(req.proofUrl);
    const handleOk = post.authorHandle.toLowerCase() === req.handle.replace(/^@/, "").toLowerCase();
    const codeOk = post.text.includes(req.challengeCode);
    return {
      verified: handleOk && codeOk,
      platformUserId: post.authorPlatformUserId,
      handle: post.authorHandle,
      proofMethod: "x_post_challenge_tee",
      evidenceHash: evidence("x", post.externalPostId, post.contentHash, req.challengeCode),
      reason: !handleOk ? "The verification post is not from the account you entered" : !codeOk ? "The verification code is not in that post" : undefined,
    };
  }
}
