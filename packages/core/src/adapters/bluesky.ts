/**
 * BlueskyAdapter — open ATProto AppView (no key, no paywall).
 * Proof-of-control: the challenge code placed in the profile description of the DID's account.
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

const APPVIEW = "https://public.api.bsky.app/xrpc";

interface BskyPostView {
  uri: string;
  cid: string;
  author: { did: string; handle: string };
  record: { text: string; createdAt: string; reply?: { root: { uri: string } } };
  embed?: { $type: string; images?: Array<{ fullsize: string; alt?: string }>; media?: { images?: Array<{ fullsize: string; alt?: string }> } };
  likeCount?: number;
  repostCount?: number;
  replyCount?: number;
  quoteCount?: number;
}
interface ThreadNode {
  post: BskyPostView;
  replies?: ThreadNode[];
}

export class BlueskyAdapter implements SocialIngestionAdapter {
  readonly platform = "bluesky" as const;
  constructor(
    private readonly fetcher: Fetcher = fetch,
    private readonly appview = APPVIEW,
  ) {}

  parseUrl(url: string): ParsedPostUrl | null {
    const u = safeUrl(url);
    if (!u || !["bsky.app", "www.bsky.app"].includes(u.hostname.toLowerCase())) return null;
    const m = /^\/profile\/([^/]+)\/post\/([a-z0-9]{8,20})$/i.exec(u.pathname.replace(/\/$/, ""));
    if (!m) return null;
    return { externalPostId: m[2]!, handle: decodeURIComponent(m[1]!), canonicalUrl: `https://bsky.app/profile/${m[1]}/post/${m[2]}` };
  }

  private async resolveDid(actor: string): Promise<string> {
    if (actor.startsWith("did:")) return actor;
    const r = await getJson<{ did: string }>(this.fetcher, `${this.appview}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(actor)}`);
    return r.did;
  }

  async fetchPost(url: string): Promise<CanonicalPost> {
    const p = this.parseUrl(url);
    if (!p) throw new AdapterError("INVALID_URL", "A Bluesky link looks like https://bsky.app/profile/<handle>/post/<id>");
    const did = await this.resolveDid(p.handle!);
    const atUri = `at://${did}/app.bsky.feed.post/${p.externalPostId}`;
    const { thread } = await getJson<{ thread: ThreadNode }>(this.fetcher, `${this.appview}/app.bsky.feed.getPostThread?depth=1&uri=${encodeURIComponent(atUri)}`);
    const post = thread?.post;
    if (!post) throw new AdapterError("NOT_FOUND", "Bluesky post not found");
    const images = post.embed?.images ?? post.embed?.media?.images ?? [];
    const replies = (thread.replies ?? []).map((r) => r.post?.record?.text).filter((t): t is string => Boolean(t));
    const selfReply = (thread.replies ?? []).some((r) => r.post?.author?.did === did);
    return finalize({
      platform: "bluesky",
      externalPostId: `${did}/${p.externalPostId}`,
      canonicalUrl: `https://bsky.app/profile/${post.author.handle}/post/${p.externalPostId}`,
      authorPlatformUserId: did,
      authorHandle: post.author.handle,
      text: post.record.text,
      postedAt: new Date(post.record.createdAt),
      mediaUrls: images.map((i) => i.fullsize),
      mediaDescriptions: images.map((i) => i.alt || "image (no alt text)"),
      hasOriginalMedia: images.length > 0,
      isThread: Boolean(post.record.reply) || selfReply,
      engagement: {
        likes: post.likeCount ?? 0,
        reposts: (post.repostCount ?? 0) + (post.quoteCount ?? 0),
        replies: post.replyCount ?? 0,
        impressions: 0,
      },
      repliesSample: replies.slice(0, 10),
      mentionsRialo: RIALO_MENTION.test(post.record.text),
    });
  }

  async verifyProofOfControl(req: ProofRequest): Promise<ProofResult> {
    const actor = req.handle.replace(/^@/, "");
    const prof = await getJson<{ did: string; handle: string; description?: string }>(
      this.fetcher,
      `${this.appview}/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`,
    );
    const ok = (prof.description ?? "").includes(req.challengeCode);
    return {
      verified: ok,
      platformUserId: prof.did,
      handle: prof.handle,
      proofMethod: "atproto_did_profile",
      evidenceHash: evidence("bluesky", prof.did, req.challengeCode),
      reason: ok ? undefined : "The verification code is not in your Bluesky bio yet",
    };
  }
}
