import { describe, expect, it } from "vitest";
import { BlueskyAdapter, FarcasterAdapter, ThreadsAdapter, XManualAdapter, createAdapters, detectPlatform, AdapterError } from "../src/adapters/index";
import type { Fetcher } from "../src/adapters/base";

function mockFetch(routes: Record<string, unknown>): Fetcher & { calls: string[] } {
  const calls: string[] = [];
  const f = (async (url: string) => {
    calls.push(url);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(routes[key]), { status: 200, headers: { "content-type": "application/json" } });
  }) as Fetcher & { calls: string[] };
  f.calls = calls;
  return f;
}

describe("URL detection", () => {
  const a = createAdapters({ fetcher: mockFetch({}) });
  it.each([
    ["https://x.com/alice/status/1234567890123", "x_manual"],
    ["https://twitter.com/alice/status/1234567890123?s=20", "x_manual"],
    ["https://bsky.app/profile/alice.bsky.social/post/3kxyzabc2def", "bluesky"],
    ["https://farcaster.xyz/alice/0x" + "a".repeat(40), "farcaster"],
    ["https://www.threads.net/@alice/post/C1a2B3c4D5e", "threads"],
  ])("%s → %s", (url, platform) => expect(detectPlatform(a, url, ["x_manual", "bluesky", "farcaster", "threads"])?.adapter.platform).toBe(platform));
  it("accepts X only by default", () => {
    expect(detectPlatform(a, "https://x.com/alice/status/1234567890123")?.adapter.platform).toBe("x_manual");
    expect(detectPlatform(a, "https://bsky.app/profile/alice.bsky.social/post/3kxyzabc2def")).toBeNull();
    expect(detectPlatform(a, "https://farcaster.xyz/alice/0x" + "a".repeat(40))).toBeNull();
  });
  it("rejects unrelated or malformed links", () => {
    expect(detectPlatform(a, "https://evil.com/alice/status/123456789")).toBeNull();
    expect(detectPlatform(a, "javascript:alert(1)")).toBeNull();
    expect(detectPlatform(a, "https://x.com/alice")).toBeNull();
  });
});

describe("XManualAdapter (no X API)", () => {
  const tweet = {
    id_str: "1868000000000000001",
    text: "Deep dive: @RialoHQ native TEE web calls remove oracle hops",
    created_at: "2026-12-10T10:00:00.000Z",
    favorite_count: 42,
    conversation_count: 7,
    user: { id_str: "999", screen_name: "alice" },
    mediaDetails: [{ media_url_https: "https://pbs.twimg.com/media/x.jpg", ext_alt_text: "architecture diagram" }],
  };
  it("snapshots via the public syndication endpoint and normalises", async () => {
    const f = mockFetch({ "cdn.syndication.twimg.com": tweet });
    const p = await new XManualAdapter(f).fetchPost("https://twitter.com/alice/status/1868000000000000001");
    expect(f.calls.every((u) => !u.includes("api.twitter.com") && !u.includes("api.x.com"))).toBe(true);
    expect(p).toMatchObject({ platform: "x_manual", authorPlatformUserId: "999", mentionsRialo: true, hasOriginalMedia: true });
    expect(p.engagement.likes).toBe(42);
    expect(p.contentHash).toMatch(/^0x[0-9a-f]{64}$/);
  });
  it("reads quote and reply references for smart engagement", async () => {
    const f = mockFetch({ "cdn.syndication.twimg.com": { ...tweet, quoted_tweet: { id_str: "1867000000000000009" }, in_reply_to_status_id_str: "1867000000000000008" } });
    const p = await new XManualAdapter(f).fetchPost("https://x.com/alice/status/1868000000000000001");
    expect(p.quotedPostId).toBe("1867000000000000009");
    expect(p.replyToPostId).toBe("1867000000000000008");
  });
  it("falls back to oEmbed", async () => {
    const f = mockFetch({
      "publish.twitter.com": { author_name: "Alice", author_url: "https://twitter.com/alice", html: '<blockquote><p lang="en">gm @RialoHQ &amp; friends</p>&mdash; Alice <a href="x">December 10, 2026</a></blockquote>' },
    });
    const p = await new XManualAdapter(f).fetchPost("https://x.com/alice/status/1868000000000000001");
    expect(p.text).toBe("gm @RialoHQ & friends");
    expect(p.postedAt.getUTCFullYear()).toBe(2026);
  });
  it("proof-of-control requires matching handle and code", async () => {
    const f = mockFetch({ "cdn.syndication.twimg.com": { ...tweet, text: "Verifying my RialFi account: RIALFI-7Q2K" } });
    const a = new XManualAdapter(f);
    expect((await a.verifyProofOfControl({ challengeCode: "RIALFI-7Q2K", handle: "@alice", proofUrl: "https://x.com/alice/status/1868000000000000001" })).verified).toBe(true);
    const bad = await a.verifyProofOfControl({ challengeCode: "RIALFI-7Q2K", handle: "bob", proofUrl: "https://x.com/alice/status/1868000000000000001" });
    expect(bad.verified).toBe(false);
  });
});

describe("BlueskyAdapter", () => {
  it("resolves handle → DID and reads the public thread", async () => {
    const f = mockFetch({
      resolveHandle: { did: "did:plc:abc" },
      getPostThread: {
        thread: {
          post: {
            uri: "at://did:plc:abc/app.bsky.feed.post/3kxyzabc2def",
            cid: "c",
            author: { did: "did:plc:abc", handle: "alice.bsky.social" },
            record: { text: "Thread on @rialo reactive txs", createdAt: "2026-12-09T00:00:00Z" },
            embed: { $type: "app.bsky.embed.images#view", images: [{ fullsize: "https://cdn/img.jpg", alt: "screenshot" }] },
            likeCount: 10,
            repostCount: 2,
            quoteCount: 1,
            replyCount: 1,
          },
          replies: [{ post: { author: { did: "did:plc:zzz" }, record: { text: "How does the TEE attest?" } } }],
        },
      },
    });
    const p = await new BlueskyAdapter(f).fetchPost("https://bsky.app/profile/alice.bsky.social/post/3kxyzabc2def");
    expect(p).toMatchObject({ externalPostId: "did:plc:abc/3kxyzabc2def", authorPlatformUserId: "did:plc:abc", mentionsRialo: true });
    expect(p.engagement).toEqual({ likes: 10, reposts: 3, replies: 1, impressions: 0 });
    expect(p.repliesSample).toEqual(["How does the TEE attest?"]);
  });
  it("profile-bio challenge", async () => {
    const f = mockFetch({ getProfile: { did: "did:plc:abc", handle: "alice.bsky.social", description: "builder · RIALFI-AB12" } });
    expect((await new BlueskyAdapter(f).verifyProofOfControl({ challengeCode: "RIALFI-AB12", handle: "alice.bsky.social" })).verified).toBe(true);
  });
});

describe("FarcasterAdapter", () => {
  const hash = "0x" + "b".repeat(40);
  it("reads cast + reactions from the hub and verifies wallet binding", async () => {
    const f = mockFetch({
      userNameProofByName: { fid: 77 },
      castById: { hash, data: { fid: 77, timestamp: 100_000_000, castAddBody: { text: "building on rialo", parentUrl: "https://farcaster.xyz/~/channel/rialo" } } },
      "reaction_type=1": { messages: [{}, {}, {}] },
      "reaction_type=2": { messages: [{}] },
      castsByParent: { messages: [{ hash: "0x1", data: { fid: 5, timestamp: 1, castAddBody: { text: "nice, source?" } } }] },
      verificationsByFid: { messages: [{ hash: "0x2", data: { fid: 77, timestamp: 1, verificationAddAddressBody: { address: "0xAbC0000000000000000000000000000000000001" } } }] },
    });
    const a = new FarcasterAdapter(f, "https://hub.test");
    const p = await a.fetchPost(`https://farcaster.xyz/alice/${hash}`);
    expect(p).toMatchObject({ externalPostId: `77/${hash}`, mentionsRialo: true });
    expect(p.engagement).toMatchObject({ likes: 3, reposts: 1, replies: 1 });
    const proof = await a.verifyProofOfControl({ challengeCode: "x", handle: "alice", walletAddress: "0xabc0000000000000000000000000000000000001" });
    expect(proof).toMatchObject({ verified: true, platformUserId: "77", proofMethod: "farcaster_fid_sig" });
  });
  it("asks for the full hash on short share links", async () => {
    await expect(new FarcasterAdapter(mockFetch({})).fetchPost("https://farcaster.xyz/alice/0xabcdef12")).rejects.toThrow(/full cast hash/);
  });
});

describe("ThreadsAdapter (MVP+)", () => {
  it("is unavailable without a Meta token", async () => {
    await expect(new ThreadsAdapter(mockFetch({})).fetchPost("https://www.threads.net/@alice/post/C1a2B3c4D5e")).rejects.toBeInstanceOf(AdapterError);
  });
});
