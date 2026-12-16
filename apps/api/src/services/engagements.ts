/**
 * Smart engagement on X. A verified RialFi creator (a "smart account") quotes or replies to another
 * creator's scored X post; the interaction is worth engager tier weight × kind weight and feeds the
 * target creator's mindshare (core SMART_ENGAGEMENT, blendedMindshareBps).
 *
 * Two ways in: the engager pastes the link of their reply/quote (`logEngagement`), or the engager's own
 * submission is a quote/reply and passes scoring (`recordFromSubmission`, called by the worker).
 * Likes and reposts are not attributable without the X API, so they never count here.
 */
import { SMART_ENGAGEMENT, smartEngagementWeight, substantiveLength, tierName, type SmartEngagementKind } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one, type Queryable } from "../db";
import type { Session } from "./auth";
import { COUNTED } from "./epoch-close";
import { epochIdAt } from "./epochs";
import { snapshot, type DemoContent } from "./submissions";
import { liveMindshare } from "./tiers";

const MAX_AGE_DAYS = 14;

interface RecordInput {
  engagerId: string;
  kind: SmartEngagementKind;
  targetPostId: string;
  engagerPostId: string;
  engagerPostUrl: string;
  text: string;
  source: "logged" | "submission";
}

type RecordResult =
  | { ok: true; id: string; kind: SmartEngagementKind; weight: number; engagerTier: number; target: { creatorId: string; submissionId: string; url: string; excerpt: string } }
  | { ok: false; code: string; message: string; status: number };

/** Validates and stores one interaction. Never throws for business rules: the caller decides. */
export async function recordEngagement(ctx: Ctx, q: Queryable, i: RecordInput): Promise<RecordResult> {
  const fail = (status: number, code: string, message: string): RecordResult => ({ ok: false, status, code, message });
  const target = await one<{ id: string; creator_id: string; canonical_url: string; excerpt: string }>(
    q,
    `SELECT id, creator_id, canonical_url, left(content_text, 120) AS excerpt FROM submissions
     WHERE platform='x_manual' AND external_post_id=$1 AND status IN ${COUNTED} LIMIT 1`,
    [i.targetPostId],
  );
  if (!target) return fail(404, "TARGET_NOT_SCORED", "The post you replied to or quoted is not a scored RialFi post yet");
  if (target.creator_id === i.engagerId) return fail(422, "SELF_ENGAGEMENT", "Replies and quotes on your own posts do not count");
  if (substantiveLength(i.text) < SMART_ENGAGEMENT.minChars)
    return fail(422, "TOO_SHORT", `Say something about the post: at least ${SMART_ENGAGEMENT.minChars} characters, not counting links and @mentions`);

  const engager = await one<{ current_tier: number; is_suspended: boolean }>(q, "SELECT current_tier, is_suspended FROM creators WHERE id=$1", [i.engagerId]);
  if (!engager || engager.is_suspended) return fail(403, "SUSPENDED", "This account cannot log engagement");
  if (engager.current_tier < 1) return fail(403, "UNRANKED", "Get one post scored first: only ranked creators count as smart accounts");

  const dayStart = new Date(ctx.now());
  dayStart.setUTCHours(0, 0, 0, 0);
  const today = await one<{ n: number }>(q, "SELECT COUNT(*)::int AS n FROM smart_engagements WHERE engager_id=$1 AND created_at >= $2", [i.engagerId, dayStart]);
  if (today!.n >= SMART_ENGAGEMENT.dailyCapPerEngager)
    return fail(429, "DAILY_CAP", `You can log ${SMART_ENGAGEMENT.dailyCapPerEngager} replies or quotes a day. Try again tomorrow (UTC)`);

  const weight = smartEngagementWeight(engager.current_tier, i.kind);
  const row = await one<{ id: string }>(
    q,
    `INSERT INTO smart_engagements(epoch_id, engager_id, target_creator_id, target_submission_id, kind, engager_tier, weight, engager_post_id, engager_post_url, content_text, source, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING RETURNING id`,
    [epochIdAt(ctx, ctx.now()), i.engagerId, target.creator_id, target.id, i.kind, engager.current_tier, weight.toFixed(3), i.engagerPostId, i.engagerPostUrl, i.text, i.source, ctx.now()],
  );
  if (!row) return fail(409, "ALREADY_COUNTED", "This reply or quote is already counted");
  return {
    ok: true,
    id: row.id,
    kind: i.kind,
    weight,
    engagerTier: engager.current_tier,
    target: { creatorId: target.creator_id, submissionId: target.id, url: target.canonical_url, excerpt: target.excerpt },
  };
}

/** The engager pastes the link of a public X reply or quote they made on another creator's scored post. */
export async function logEngagement(ctx: Ctx, s: Session, body: { url?: string; demoContent?: DemoContent }) {
  if (!body.url) throw new ApiError(400, "URL_REQUIRED", "Paste the link to your reply or quote on X");
  const identity = await one<{ platform_user_id: string; handle: string }>(
    ctx.db,
    "SELECT platform_user_id, handle FROM social_identities WHERE creator_id=$1 AND platform='x_manual' AND is_active LIMIT 1",
    [s.creatorId],
  );
  if (!identity) throw new ApiError(422, "X_NOT_LINKED", "Link your X account in Passport first");
  const post = await snapshot(ctx, body.url, identity.platform_user_id, identity.handle, body.demoContent);
  if (post.authorPlatformUserId.toLowerCase() !== identity.platform_user_id.toLowerCase())
    throw new ApiError(422, "NOT_YOUR_POST", `This post is not from your linked X account @${identity.handle}`);
  if (ctx.now().getTime() - post.postedAt.getTime() > MAX_AGE_DAYS * 86_400_000) throw new ApiError(422, "TOO_OLD", `Only replies and quotes from the last ${MAX_AGE_DAYS} days count`);
  const kind: SmartEngagementKind | null = post.quotedPostId ? "quote" : post.replyToPostId ? "reply" : null;
  if (!kind) throw new ApiError(422, "NOT_REPLY_OR_QUOTE", "This post is not a reply or a quote. Reply to or quote another creator's scored post on X, then paste that link");

  const r = await recordEngagement(ctx, ctx.db, {
    engagerId: s.creatorId,
    kind,
    targetPostId: (kind === "quote" ? post.quotedPostId : post.replyToPostId)!,
    engagerPostId: post.externalPostId,
    engagerPostUrl: post.canonicalUrl,
    text: post.text,
    source: "logged",
  });
  if (!r.ok) throw new ApiError(r.status, r.code, r.message);
  return { id: r.id, kind: r.kind, weight: r.weight, engagerTier: r.engagerTier, engagerTierName: tierName(r.engagerTier), target: { url: r.target.url, excerpt: r.target.excerpt } };
}

/** Worker hook: a scored submission that quotes or replies to another creator's scored post. Business-rule misses are ignored. */
export async function recordFromSubmission(ctx: Ctx, q: Queryable, sub: { creator_id: string; external_post_id: string; canonical_url: string; content_text: string; quoted_post_id: string | null; reply_to_post_id: string | null; platform: string }) {
  if (sub.platform !== "x_manual") return null;
  const kind: SmartEngagementKind | null = sub.quoted_post_id ? "quote" : sub.reply_to_post_id ? "reply" : null;
  if (!kind) return null;
  const r = await recordEngagement(ctx, q, {
    engagerId: sub.creator_id,
    kind,
    targetPostId: (kind === "quote" ? sub.quoted_post_id : sub.reply_to_post_id)!,
    engagerPostId: sub.external_post_id,
    engagerPostUrl: sub.canonical_url,
    text: sub.content_text,
    source: "submission",
  });
  return r.ok ? r : null;
}

/** What I gave and what I received this epoch, plus my live mindshare. */
export async function myEngagements(ctx: Ctx, s: Session) {
  const epochId = epochIdAt(ctx, ctx.now());
  const cols = `e.id, e.kind, e.weight::float8 AS weight, e.engager_tier, e.engager_post_url, left(e.content_text, 140) AS excerpt, e.source, e.created_at`;
  const [given, received, live] = await Promise.all([
    many(
      ctx.db,
      `SELECT ${cols}, t.rialo_address AS other_address, t.display_name AS other_name,
         (SELECT handle FROM social_identities si WHERE si.creator_id=t.id AND si.platform='x_manual' AND si.is_active LIMIT 1) AS other_handle
       FROM smart_engagements e JOIN creators t ON t.id=e.target_creator_id WHERE e.engager_id=$1 AND e.epoch_id=$2 ORDER BY e.created_at DESC LIMIT 50`,
      [s.creatorId, epochId],
    ),
    many(
      ctx.db,
      `SELECT ${cols}, g.rialo_address AS other_address, g.display_name AS other_name,
         (SELECT handle FROM social_identities si WHERE si.creator_id=g.id AND si.platform='x_manual' AND si.is_active LIMIT 1) AS other_handle
       FROM smart_engagements e JOIN creators g ON g.id=e.engager_id WHERE e.target_creator_id=$1 AND e.epoch_id=$2 ORDER BY e.weight DESC, e.created_at DESC LIMIT 50`,
      [s.creatorId, epochId],
    ),
    liveMindshare(ctx.db, epochId),
  ]);
  const mine = live.get(s.creatorId);
  const dayStart = new Date(ctx.now());
  dayStart.setUTCHours(0, 0, 0, 0);
  const today = await one<{ n: number }>(ctx.db, "SELECT COUNT(*)::int AS n FROM smart_engagements WHERE engager_id=$1 AND created_at >= $2", [s.creatorId, dayStart]);
  return {
    epochId,
    score: mine?.smartEngagement ?? 0,
    mindshareBps: mine?.mindshareBps ?? 0,
    loggedToday: today!.n,
    dailyCap: SMART_ENGAGEMENT.dailyCapPerEngager,
    given,
    received,
  };
}
