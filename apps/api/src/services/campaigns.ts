import { keccak256, stringToHex, isAddress, getAddress } from "viem";
import { ENABLED_PLATFORMS, epochPoints, isEnabledPlatform, mindshareBps, type Hex } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one } from "../db";
import { COUNTED } from "./epoch-close";
import { epochIdAt } from "./epochs";
import { X_OAUTH } from "./identities";

/** Live boards list only creators who signed in with X: the join gives their handle and drops everyone else. */
// Signed in with X and not suspended: the lateral returns no row otherwise, so the inner join drops the creator.
const X_SIGNED_IN = `JOIN LATERAL (SELECT si.handle FROM social_identities si
     WHERE si.creator_id=cr.id AND si.platform='x_manual' AND si.is_active AND si.proof_method='${X_OAUTH}' AND NOT cr.is_suspended
     ORDER BY si.verified_at DESC LIMIT 1) xi ON TRUE`;

/** Markdown line → plain text for one-line teasers (cards never render raw `**`). */
const plainText = (md: string) =>
  md.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`]+/g, "").replace(/^\s*[-*>]\s+/, "").trim();

/** Jan 2026 X policy: reward modes that pay per post (esp. via X API) are refused outright. */
export const ALLOWED_REWARD_MODES = ["reputation_only", "access_allowlist", "ecosystem_grant", "partner_perk"] as const;
const BANNED_REWARD_MODES = /x_api|pay_per|per_post|per_tweet|post_bounty|tweet_bounty|cash/i;

const CARD_SQL = `SELECT c.id, c.slug, c.title, c.brief_markdown, c.reward_mode, c.allowed_platforms::text[] AS allowed_platforms, c.min_tier, c.status,
    c.starts_at, c.ends_at, c.difficulty, c.benefit_label, c.access_gate_id,
    (SELECT COUNT(*)::int FROM submissions s WHERE s.campaign_id=c.id AND s.status IN ${COUNTED}) AS valid_submissions,
    (SELECT COUNT(DISTINCT s.creator_id)::int FROM submissions s WHERE s.campaign_id=c.id) AS participants
  FROM campaigns c`;

const card = (r: Record<string, unknown>) => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  teaser: plainText(String(r.brief_markdown).split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? "").slice(0, 180),
  rewardMode: r.reward_mode,
  benefitLabel: r.benefit_label,
  difficulty: r.difficulty,
  minTier: r.min_tier,
  allowedPlatforms: r.allowed_platforms,
  status: r.status,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  accessGateId: r.access_gate_id === null ? null : String(r.access_gate_id),
  validSubmissions: r.valid_submissions,
  participants: r.participants,
});

export async function listCampaigns(ctx: Ctx, q: { status?: string; difficulty?: string }) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (q.status && q.status !== "all") {
    if (!["draft", "active", "settling", "finalized", "archived"].includes(q.status)) throw new ApiError(400, "INVALID_PARAM", "status is not valid");
    params.push(q.status);
    where.push(`c.status = $${params.length}`);
  } else if (!q.status) where.push("c.status IN ('active','settling')");
  if (q.difficulty) {
    params.push(q.difficulty);
    where.push(`c.difficulty = $${params.length}`);
  }
  const rows = await many(ctx.db, `${CARD_SQL} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY (c.status='active') DESC, c.min_tier, c.ends_at`, params);
  return rows.map(card);
}

export async function getCampaign(ctx: Ctx, slug: string) {
  const r = await one<Record<string, unknown>>(ctx.db, `${CARD_SQL} WHERE c.slug=$1`, [slug]);
  if (!r) throw new ApiError(404, "NOT_FOUND", "campaign not found");
  const extra = (await one<Record<string, unknown>>(ctx.db, "SELECT knowledge_base, knowledge_base_cid, checklist, example_post, partner_address, key_points, must_mention, avoid FROM campaigns WHERE id=$1", [r.id]))!;
  const gate = r.access_gate_id ? await one(ctx.db, "SELECT gate_id::text AS gate_id, name, min_tier, min_rep_score, min_mindshare_bps, max_claims, claimed_count FROM access_gates WHERE gate_id=$1", [r.access_gate_id]) : null;
  return {
    ...card(r),
    briefMarkdown: r.brief_markdown,
    knowledgeBase: extra.knowledge_base || ctx.cfg.defaultKnowledgeBase,
    knowledgeBaseCid: extra.knowledge_base_cid,
    checklist: extra.checklist,
    keyPoints: extra.key_points ?? [],
    mustMention: extra.must_mention ?? [],
    avoid: extra.avoid ?? [],
    examplePost: extra.example_post,
    partnerAddress: extra.partner_address,
    gate,
  };
}

export async function campaignLeaderboard(ctx: Ctx, slug: string) {
  const c = await one<{ id: string }>(ctx.db, "SELECT id FROM campaigns WHERE slug=$1", [slug]);
  if (!c) throw new ApiError(404, "NOT_FOUND", "campaign not found");
  const rows = await many<BoardRow>(
    ctx.db,
    `SELECT cr.rialo_address AS address, cr.display_name, xi.handle AS x_handle, cr.current_tier AS tier, array_agg(s.final_points::float8 ORDER BY s.final_points DESC) AS points
     FROM submissions s JOIN creators cr ON cr.id=s.creator_id ${X_SIGNED_IN}
     WHERE s.campaign_id=$1 AND s.status IN ${COUNTED} GROUP BY cr.id, xi.handle`,
    [c.id],
  );
  return rankRows(rows);
}

interface BoardRow { address: string; display_name: string | null; x_handle: string; tier: number; points: number[] }

function rankRows(rows: BoardRow[]) {
  const pts = rows.map((r) => epochPoints(r.points));
  const ms = mindshareBps(pts);
  return rows
    .map((r, i) => ({ address: r.address, displayName: r.display_name, xHandle: r.x_handle, tier: r.tier, points: Math.round(pts[i]! * 100) / 100, mindshareBps: ms[i]!, posts: r.points.length }))
    .sort((a, b) => b.points - a.points || a.address.localeCompare(b.address))
    .map((r, i) => ({ rank: i + 1, ...r }));
}

/** Epoch leaderboard: the stored (closed) epoch if available, otherwise a live provisional ranking. */
export async function epochLeaderboard(ctx: Ctx, epochId?: number, limit = 50) {
  const id = epochId ?? epochIdAt(ctx, ctx.now());
  const ep = await one<{ merkle_root: string | null; is_finalized: boolean; proposed_at: Date | null }>(ctx.db, "SELECT merkle_root, is_finalized, proposed_at FROM epochs WHERE epoch_id=$1", [id]);
  if (ep?.proposed_at) {
    const rows = await many(
      ctx.db,
      `SELECT es.rank_in_epoch AS rank, c.rialo_address AS address, c.display_name, es.tier, es.rep_total, es.mindshare_bps, es.raw_epoch_points::float AS points, es.valid_submissions AS posts
       FROM epoch_scores es JOIN creators c ON c.id=es.creator_id WHERE es.epoch_id=$1 ORDER BY es.rank_in_epoch LIMIT $2`,
      [id, limit],
    );
    return { epochId: id, provisional: false, finalized: ep.is_finalized, merkleRoot: ep.merkle_root, entries: rows };
  }
  const rows = await many<BoardRow>(
    ctx.db,
    `SELECT cr.rialo_address AS address, cr.display_name, xi.handle AS x_handle, cr.current_tier AS tier, array_agg(s.final_points::float8 ORDER BY s.final_points DESC) AS points
     FROM submissions s JOIN creators cr ON cr.id=s.creator_id ${X_SIGNED_IN}
     WHERE s.epoch_id=$1 AND s.status IN ${COUNTED} GROUP BY cr.id, xi.handle`,
    [id],
  );
  return { epochId: id, provisional: true, finalized: false, merkleRoot: null, entries: rankRows(rows).slice(0, limit) };
}

export interface CampaignInput {
  slug: string;
  title: string;
  briefMarkdown: string;
  knowledgeBase: string;
  rewardMode: string;
  partnerAddress: string;
  allowedPlatforms?: string[];
  minTier?: number;
  startsAt: string;
  endsAt: string;
  difficulty?: "beginner" | "intermediate" | "builder";
  benefitLabel?: string;
  checklist?: string[];
  examplePost?: string;
  accessGateId?: string;
  status?: "draft" | "active";
}

export async function createCampaign(ctx: Ctx, b: CampaignInput) {
  if (!b.rewardMode || BANNED_REWARD_MODES.test(b.rewardMode) || !(ALLOWED_REWARD_MODES as readonly string[]).includes(b.rewardMode)) {
    throw new ApiError(422, "X_POLICY_VIOLATION", "Reward mode not allowed. RialFi does not pay per post (X policy, Jan 2026). Use reputation_only, access_allowlist, ecosystem_grant or partner_perk.", {
      allowed: ALLOWED_REWARD_MODES,
    });
  }
  if (!/^[a-z0-9-]{3,80}$/.test(b.slug ?? "")) throw new ApiError(400, "INVALID_SLUG", "slug: 3 to 80 lowercase letters, digits or hyphens");
  if (!b.title || b.title.length > 140) throw new ApiError(400, "INVALID_TITLE", "title is required (140 characters at most)");
  if (!b.knowledgeBase || b.knowledgeBase.length < 40) throw new ApiError(400, "KB_REQUIRED", "knowledge base is required: it is the AI judges' source of facts");
  if (!isAddress(b.partnerAddress ?? "", { strict: false })) throw new ApiError(400, "INVALID_ADDRESS", "partner address is not valid");
  const platforms = b.allowedPlatforms ?? [...ENABLED_PLATFORMS];
  if (!platforms.length || platforms.some((p) => !isEnabledPlatform(p))) throw new ApiError(400, "INVALID_PLATFORM", "campaigns accept X posts only");
  const starts = new Date(b.startsAt);
  const ends = new Date(b.endsAt);
  if (!(ends > starts)) throw new ApiError(400, "INVALID_DATES", "end date must be after start date");
  const kbCid = `rialfi-kb:${keccak256(stringToHex(b.knowledgeBase))}`;
  const row = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO campaigns(slug, partner_address, title, brief_markdown, knowledge_base_cid, reward_mode, allowed_platforms, min_tier, status, starts_at, ends_at,
        difficulty, benefit_label, knowledge_base, checklist, example_post, access_gate_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7::social_platform[],$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
     ON CONFLICT (slug) DO NOTHING RETURNING id`,
    [
      b.slug,
      getAddress(b.partnerAddress as Hex),
      b.title,
      b.briefMarkdown ?? "",
      kbCid,
      b.rewardMode,
      platforms,
      b.minTier ?? 1,
      b.status ?? "active",
      starts,
      ends,
      b.difficulty ?? "beginner",
      b.benefitLabel ?? "Allowlist",
      b.knowledgeBase,
      JSON.stringify(b.checklist ?? []),
      b.examplePost ?? null,
      b.accessGateId ?? null,
    ],
  );
  if (!row) throw new ApiError(409, "SLUG_TAKEN", "slug already taken");
  return { id: row.id, slug: b.slug, knowledgeBaseCid: kbCid };
}
