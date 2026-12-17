/**
 * Points ranking → tiers. Every verified creator with points is ranked by all-time points
 * (ties share a rank); the rank decides the tier (core rankTier: top 2% Legend … rest Stone).
 * `refreshTiers` keeps creators.current_tier in step after every score change, so campaign
 * minimums, partner gates and the Passport all read the same tier.
 */
import {
  SMART_ENGAGEMENT,
  TIERS,
  blendedMindshareBps,
  competitionRanks,
  epochPoints,
  groupCircles,
  nextTierTarget,
  rankTier,
  smartEngagementScore,
  tierCutoffRank,
  tierName,
} from "@rialfi/core";
import type { Ctx } from "../context";
import { many, type Queryable } from "../db";
import { epochIdAt } from "./epochs";
import { COUNTED } from "./epoch-close";
import { mediaUrl } from "./media";

interface RankRow {
  id: string;
  address: string;
  display_name: string | null;
  avatar_media_id: string | null;
  x_handle: string | null;
  verified: boolean;
  suspended: boolean;
  current_tier: number;
  total_points: number;
  posts: number;
}

async function rankRows(q: Queryable): Promise<RankRow[]> {
  return many<RankRow>(
    q,
    `SELECT c.id, c.rialo_address AS address, c.display_name, c.avatar_media_id, c.current_tier, c.is_suspended AS suspended,
       (SELECT si.handle FROM social_identities si WHERE si.creator_id=c.id AND si.platform='x_manual' AND si.is_active ORDER BY si.verified_at DESC LIMIT 1) AS x_handle,
       EXISTS (SELECT 1 FROM social_identities si WHERE si.creator_id=c.id AND si.is_active) AS verified,
       COALESCE(SUM(s.final_points) FILTER (WHERE s.status IN ${COUNTED}), 0)::float8 AS total_points,
       (COUNT(s.id) FILTER (WHERE s.status IN ${COUNTED}))::int AS posts
     FROM creators c LEFT JOIN submissions s ON s.creator_id=c.id
     GROUP BY c.id`,
  );
}

/** The ranking as plain data: rank and tier for every creator (unranked → rank 0, tier 0). */
export async function computeRanking(q: Queryable) {
  const rows = await rankRows(q);
  const eligible = rows.map((r) => (r.verified && !r.suspended ? r.total_points : 0));
  const ranks = competitionRanks(eligible);
  const ranked = eligible.filter((p) => p > 0).length;
  const list = rows.map((r, i) => ({ ...r, rank: ranks[i]!, tier: rankTier(ranks[i]!, ranked) }));
  const pointsAtRank = (rank: number) => {
    const hit = list.filter((x) => x.rank > 0 && x.rank <= rank).sort((a, b) => b.rank - a.rank)[0];
    return hit ? hit.total_points : null;
  };
  return { list, ranked, pointsAtRank };
}

/** Recomputes every creator's tier from the points ranking; returns how many tiers changed. */
export async function refreshTiers(q: Queryable): Promise<number> {
  const { list } = await computeRanking(q);
  const changed = list.filter((r) => r.tier !== r.current_tier);
  if (!changed.length) return 0;
  await q.query(
    `UPDATE creators c SET current_tier=v.tier, updated_at=NOW()
     FROM (SELECT unnest($1::uuid[]) AS id, unnest($2::smallint[]) AS tier) v WHERE c.id=v.id`,
    [changed.map((r) => r.id), changed.map((r) => r.tier)],
  );
  return changed.length;
}

/** Smart engagement score per creator for one epoch. */
export async function smartEngagementByCreator(q: Queryable, epochId: number): Promise<Map<string, number>> {
  const rows = await many<{ target_creator_id: string; engager_id: string; weight: number }>(
    q,
    "SELECT target_creator_id, engager_id, weight::float8 AS weight FROM smart_engagements WHERE epoch_id=$1",
    [epochId],
  );
  const byTarget = new Map<string, Array<{ engager: string; weight: number }>>();
  for (const r of rows) {
    const list = byTarget.get(r.target_creator_id) ?? [];
    list.push({ engager: r.engager_id, weight: r.weight });
    byTarget.set(r.target_creator_id, list);
  }
  return new Map([...byTarget].map(([id, items]) => [id, smartEngagementScore(items)]));
}

/** Live (provisional) mindshare for the open epoch: points share blended with smart engagement share. */
export async function liveMindshare(q: Queryable, epochId: number) {
  const pts = await many<{ creator_id: string; points: number[] }>(
    q,
    `SELECT creator_id, array_agg(final_points::float8) AS points FROM submissions WHERE epoch_id=$1 AND status IN ${COUNTED} GROUP BY creator_id`,
    [epochId],
  );
  const smart = await smartEngagementByCreator(q, epochId);
  const ids = [...new Set([...pts.map((p) => p.creator_id), ...smart.keys()])];
  const epochPts = new Map(pts.map((p) => [p.creator_id, epochPoints(p.points)]));
  const bps = blendedMindshareBps(
    ids.map((id) => epochPts.get(id) ?? 0),
    ids.map((id) => smart.get(id) ?? 0),
  );
  return new Map(ids.map((id, i) => [id, { epochPoints: epochPts.get(id) ?? 0, smartEngagement: smart.get(id) ?? 0, mindshareBps: bps[i]! }]));
}

export function tierTable(ranked: number) {
  return TIERS.map((t) => ({
    id: t.id,
    name: t.name,
    topPct: t.id === 0 ? null : t.topPct,
    perks: t.perks,
    cutoffRank: t.id === 0 ? null : tierCutoffRank(t.id, ranked),
  }));
}

/** Public leaderboard: all-time points ranking with tiers, plus this epoch's live mindshare. */
export async function leaderboard(ctx: Ctx, opts: { limit?: number; offset?: number; me?: string | null } = {}) {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const epochId = epochIdAt(ctx, ctx.now());
  const [{ list, ranked }, live] = await Promise.all([computeRanking(ctx.db), liveMindshare(ctx.db, epochId)]);
  const entry = (r: (typeof list)[number]) => {
    const m = live.get(r.id);
    return {
      rank: r.rank,
      address: r.address,
      displayName: r.display_name,
      xHandle: r.x_handle,
      avatarUrl: mediaUrl(r.avatar_media_id),
      tier: r.tier,
      tierName: tierName(r.tier),
      totalPoints: Math.round(r.total_points * 10) / 10,
      posts: r.posts,
      epochPoints: Math.round((m?.epochPoints ?? 0) * 10) / 10,
      smartEngagement: m?.smartEngagement ?? 0,
      mindshareBps: m?.mindshareBps ?? 0,
    };
  };
  const sorted = list.filter((r) => r.rank > 0).sort((a, b) => a.rank - b.rank || b.total_points - a.total_points || a.address.localeCompare(b.address));
  const mine = opts.me ? list.find((r) => r.id === opts.me) : undefined;
  return {
    epochId,
    ranked,
    tiers: tierTable(ranked),
    smartEngagement: { tierWeight: SMART_ENGAGEMENT.tierWeight, kindWeight: SMART_ENGAGEMENT.kindWeight, mindshareWeight: SMART_ENGAGEMENT.mindshareWeight },
    entries: sorted.slice(offset, offset + limit).map(entry),
    me: mine ? entry(mine) : null,
  };
}

/** Rank, tier and the next-tier target for one creator (Passport). */
export async function standing(ctx: Ctx, creatorId: string) {
  const { list, ranked, pointsAtRank } = await computeRanking(ctx.db);
  const r = list.find((x) => x.id === creatorId);
  const tier = r?.tier ?? 0;
  const points = r?.total_points ?? 0;
  return {
    rank: r?.rank ?? 0,
    ranked,
    tier,
    tierName: tierName(tier),
    totalPoints: Math.round(points * 10) / 10,
    next: nextTierTarget({ tier, points, ranked, pointsAtRank }),
  };
}

/**
 * Circles: creators joined by smart engagement (a reply or quote on another creator's scored post),
 * all time. Ranked by the members' combined all-time points; named after the member with the most points.
 */
export async function circles(ctx: Ctx, opts: { me?: string | null } = {}) {
  const [{ list }, edges] = await Promise.all([
    computeRanking(ctx.db),
    many<{ from: string; to: string }>(ctx.db, "SELECT engager_id AS from, target_creator_id AS to FROM smart_engagements"),
  ]);
  const byId = new Map(list.map((r) => [r.id, r]));
  const groups = groupCircles(edges)
    .map((g) => {
      const members = g.members
        .map((id) => byId.get(id))
        .filter((r): r is (typeof list)[number] => Boolean(r))
        .sort((a, b) => b.total_points - a.total_points || a.address.localeCompare(b.address));
      const totalPoints = members.reduce((s, m) => s + m.total_points, 0);
      return { ids: members.map((m) => m.id), members, links: g.links, interactions: g.interactions, totalPoints };
    })
    .filter((g) => g.members.length >= 2)
    .sort((a, b) => b.totalPoints - a.totalPoints || b.members.length - a.members.length || a.members[0]!.address.localeCompare(b.members[0]!.address));
  const out = groups.map((g, i) => ({
    rank: i + 1,
    lead: { address: g.members[0]!.address, displayName: g.members[0]!.display_name, xHandle: g.members[0]!.x_handle },
    size: g.members.length,
    links: g.links,
    interactions: g.interactions,
    totalPoints: Math.round(g.totalPoints * 10) / 10,
    members: g.members.map((m) => ({
      address: m.address,
      displayName: m.display_name,
      xHandle: m.x_handle,
      avatarUrl: mediaUrl(m.avatar_media_id),
      tier: m.tier,
      tierName: tierName(m.tier),
      totalPoints: Math.round(m.total_points * 10) / 10,
    })),
  }));
  const mineIdx = opts.me ? groups.findIndex((g) => g.ids.includes(opts.me!)) : -1;
  return { circles: out, mine: mineIdx >= 0 ? out[mineIdx]! : null, linkedCreators: groups.reduce((s, g) => s + g.members.length, 0) };
}
