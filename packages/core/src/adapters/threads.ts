/**
 * ThreadsAdapter — MVP+ / phase 1.1. The interface is live from day one; fetching requires the
 * creator's own Meta Threads OAuth token (Threads API only exposes a user's own media).
 */
import type { CanonicalPost } from "../types";
import {
  AdapterError,
  RIALO_MENTION,
  evidence,
  finalize,
  getJson,
  safeUrl,
  type AdapterContext,
  type Fetcher,
  type ParsedPostUrl,
  type ProofRequest,
  type ProofResult,
  type SocialIngestionAdapter,
} from "./base";

const GRAPH = "https://graph.threads.net/v1.0";

interface ThreadsMedia {
  id: string;
  permalink: string;
  text?: string;
  timestamp: string;
  username: string;
  media_type: string;
  media_url?: string;
}

export class ThreadsAdapter implements SocialIngestionAdapter {
  readonly platform = "threads" as const;
  constructor(private readonly fetcher: Fetcher = fetch) {}

  parseUrl(url: string): ParsedPostUrl | null {
    const u = safeUrl(url);
    if (!u || !["threads.net", "www.threads.net", "threads.com", "www.threads.com"].includes(u.hostname.toLowerCase())) return null;
    const m = /^\/@([A-Za-z0-9._]{1,30})\/post\/([A-Za-z0-9_-]{6,20})/.exec(u.pathname);
    if (!m) return null;
    return { externalPostId: m[2]!, handle: m[1]!, canonicalUrl: `https://www.threads.net/@${m[1]}/post/${m[2]}` };
  }

  private requireToken(ctx?: AdapterContext): string {
    if (!ctx?.accessToken) throw new AdapterError("UNAVAILABLE", "Threads arrives in phase 1.1 and needs a Threads account connected through Meta first");
    return ctx.accessToken;
  }

  async fetchPost(url: string, ctx?: AdapterContext): Promise<CanonicalPost> {
    const p = this.parseUrl(url);
    if (!p) throw new AdapterError("INVALID_URL", "A Threads link looks like https://www.threads.net/@<handle>/post/<id>");
    const token = this.requireToken(ctx);
    const list = await getJson<{ data: ThreadsMedia[] }>(
      this.fetcher,
      `${GRAPH}/me/threads?fields=id,permalink,text,timestamp,username,media_type,media_url&limit=100&access_token=${encodeURIComponent(token)}`,
    );
    const m = list.data.find((x) => x.permalink.includes(`/post/${p.externalPostId}`));
    if (!m) throw new AdapterError("NOT_FOUND", "this Threads post is not from the connected account");
    const ins = await getJson<{ data: Array<{ name: string; values?: Array<{ value: number }>; total_value?: { value: number } }> }>(
      this.fetcher,
      `${GRAPH}/${m.id}/insights?metric=likes,replies,reposts,quotes,views&access_token=${encodeURIComponent(token)}`,
    );
    const metric = (n: string) => {
      const d = ins.data.find((x) => x.name === n);
      return d?.total_value?.value ?? d?.values?.[0]?.value ?? 0;
    };
    const text = m.text ?? "";
    return finalize({
      platform: "threads",
      externalPostId: m.id,
      canonicalUrl: p.canonicalUrl,
      authorPlatformUserId: m.username.toLowerCase(),
      authorHandle: m.username,
      text,
      postedAt: new Date(m.timestamp),
      mediaUrls: m.media_url ? [m.media_url] : [],
      mediaDescriptions: m.media_url ? [`${m.media_type.toLowerCase()} (no alt text)`] : [],
      hasOriginalMedia: Boolean(m.media_url),
      isThread: false,
      engagement: { likes: metric("likes"), reposts: metric("reposts") + metric("quotes"), replies: metric("replies"), impressions: metric("views") },
      repliesSample: [],
      mentionsRialo: RIALO_MENTION.test(text),
    });
  }

  async verifyProofOfControl(req: ProofRequest, ctx?: AdapterContext): Promise<ProofResult> {
    const token = this.requireToken(ctx);
    const me = await getJson<{ id: string; username: string; threads_biography?: string }>(
      this.fetcher,
      `${GRAPH}/me?fields=id,username,threads_biography&access_token=${encodeURIComponent(token)}`,
    );
    const handleOk = me.username.toLowerCase() === req.handle.replace(/^@/, "").toLowerCase();
    return {
      verified: handleOk,
      platformUserId: me.id,
      handle: me.username,
      proofMethod: "threads_meta_oauth",
      evidenceHash: evidence("threads", me.id, req.challengeCode),
      reason: handleOk ? undefined : "The connected Threads account does not match the handle you entered",
    };
  }
}
