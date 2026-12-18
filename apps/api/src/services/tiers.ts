/**
 * Points ranking → tiers, synced every 6 hours. Every creator who connected X by signing in with X and has points is ranked by
 * all-time points (ties share a rank); the rank decides the tier (core rankTier: top 2% Legend … rest Stone).
 * Points count the moment a post is scored, but rank and tier move only at a sync: 00:00, 06:00, 12:00
 * and 18:00 UTC. Each sync stores the ranking as it stood at that moment (posts scored and engagement
 * logged up to then), so a sync taken late, on the first request after the boundary, is still exact.
 * The sync also writes creators.current_tier, so campaign minimums, partner gates and the Passport
 * read the same tier as the leaderboard.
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
import { many, one, tx, type Db, type Queryable } from "../db";
import { epochIdAt } from "./epochs";
import { COUNTED } from "./epoch-close";
import { mediaUrl } from "./media";
import { X_OAUTH } from "./identities";

export const SYNC_HOURS = 6;
const SLOT_MS = SYNC_HOURS * 3_600_000;
/** How long old syncs are kept (they feed rank movement and, later, history). */
const KEEP_MS = 60 * 86_400_000;

/** The sync slot a moment falls in: the last 00/06/12/18 UTC boundary at or before it. */
export function syncSlot(at: Date): Date {
  return new Date(Math.floor(at.getTime() / SLOT_MS) * SLOT_MS);
}

interface RankRow {
  id: string;
  verified: boolean;
  suspended: boolean;
  current_tier: number;
  total_points: number;
  posts: number;
}

/** All-time points per creator, counting only what was scored (and linked) by `cutoff`. */
async function rankRows(q: Queryable, cutoff: Date): Promise<RankRow[]> {
  return many<RankRow>(
    q,
    `SELECT c.id, c.current_tier, c.is_suspended AS suspended,
       EXISTS (SELECT 1 FROM social_identities si WHERE si.creator_id=c.id AND si.is_active AND si.proof_method='${X_OAUTH}' AND si.verified_at <= $1) AS verified,
       COALESCE(SUM(s.final_points) FILTER (WHERE s.status IN ${COUNTED} AND COALESCE(s.scored_at, s.submitted_at) <= $1), 0)::float8 AS total_points,
       (COUNT(s.id) FILTER (WHERE s.status IN ${COUNTED} AND COALESCE(s.scored_at, s.submitted_at) <= $1))::int AS posts
     FROM creators c LEFT JOIN submissions s ON s.creator_id=c.id
     GROUP BY c.id`,
    [cutoff],
  );
}

/** The ranking as plain data at `cutoff`: rank and tier for every creator (unranked → rank 0, tier 0). */
export async function computeRanking(q: Queryable, cutoff: Date) {
  const rows = await rankRows(q, cutoff);
  const eligible = rows.map((r) => (r.verified && !r.suspended ? r.total_points : 0));
  const ranks = competitionRanks(eligible);
  const ranked = eligible.filter((p) => p > 0).length;
  const list = rows.map((r, i) => ({ ...r, rank: ranks[i]!, tier: rankTier(ranks[i]!, ranked) }));
  return { list, ranked };
}

type SyncEnv = { db: Db; cfg: { epochGenesis: Date }; now: () => Date };

/** Builds and stores one sync. Returns false when it already existed (and `replace` was not asked). */
async function buildSync(c: Queryable, env: SyncEnv, slot: Date, cutoff: Date, opts: { replace?: boolean; writeTiers?: boolean }) {
  const hit = await one(c, "SELECT 1 FROM leaderboard_syncs WHERE slot_at=$1", [slot]);
  if (hit && !opts.replace) return false;
  if (hit) await c.query("DELETE FROM leaderboard_syncs WHERE slot_at=$1", [slot]);
  const epochId = epochIdAt(env, cutoff);
  const [{ list, ranked }, live] = await Promise.all([computeRanking(c, cutoff), liveMindshare(c, epochId, cutoff)]);
  await c.query("INSERT INTO leaderboard_syncs(slot_at, cutoff_at, epoch_id, ranked) VALUES ($1,$2,$3,$4)", [slot, cutoff, epochId, ranked]);
  const rows = list.filter((r) => r.rank > 0);
  if (rows.length) {
    await c.query(
      `INSERT INTO leaderboard_rows(slot_at, creator_id, rank, tier, total_points, posts, epoch_points, smart_engagement, mindshare_bps)
       SELECT $1, * FROM unnest($2::uuid[], $3::int[], $4::smallint[], $5::numeric[], $6::int[], $7::numeric[], $8::numeric[], $9::int[])`,
      [
        slot,
        rows.map((r) => r.id),
        rows.map((r) => r.rank),
        rows.map((r) => r.tier),
        rows.map((r) => r.total_points.toFixed(4)),
        rows.map((r) => r.posts),
        rows.map((r) => (live.get(r.id)?.epochPoints ?? 0).toFixed(4)),
        rows.map((r) => (live.get(r.id)?.smartEngagement ?? 0).toFixed(4)),
        rows.map((r) => live.get(r.id)?.mindshareBps ?? 0),
      ],
    );
  }
  if (opts.writeTiers) {
    const changed = list.filter((r) => r.tier !== r.current_tier);
    if (changed.length)
      await c.query(
        `UPDATE creators c SET current_tier=v.tier, updated_at=NOW()
         FROM (SELECT unnest($1::uuid[]) AS id, unnest($2::smallint[]) AS tier) v WHERE c.id=v.id`,
        [changed.map((r) => r.id), changed.map((r) => r.tier)],
      );
  }
  return true;
}

/**
 * Makes sure the current 6-hour sync exists (and the one before it, so rank movement always compares
 * neighbouring syncs). `force` re-takes the current sync with everything up to now: for operators and tests.
 * Returns the slot the leaderboard is showing.
 */
export async function syncLeaderboard(env: SyncEnv, opts: { force?: boolean } = {}): Promise<Date> {
  const now = env.now();
  const slot = syncSlot(now);
  if (!opts.force && (await one(env.db, "SELECT 1 FROM leaderboard_syncs WHERE slot_at=$1", [slot]))) return slot;
  await tx(env.db, async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('rialfi.leaderboard_sync'))");
    const prev = new Date(slot.getTime() - SLOT_MS);
    await buildSync(c, env, prev, prev, {});
    await buildSync(c, env, slot, opts.force ? now : slot, { replace: opts.force, writeTiers: true });
    await c.query("DELETE FROM leaderboard_syncs WHERE slot_at < $1", [new Date(slot.getTime() - KEEP_MS)]);
  });
  return slot;
}

function syncInfo(slot: Date, cutoff: Date | null) {
  return {
    intervalHours: SYNC_HOURS,
    syncedAt: slot.toISOString(),
    cutoffAt: (cutoff ?? slot).toISOString(),
    nextSyncAt: new Date(slot.getTime() + SLOT_MS).toISOString(),
  };
}

/** Smart engagement score per creator for one epoch. */
export async function smartEngagementByCreator(q: Queryable, epochId: number, cutoff?: Date): Promise<Map<string, number>> {
  const rows = await many<{ target_creator_id: string; engager_id: string; weight: number }>(
    q,
    "SELECT target_creator_id, engager_id, weight::float8 AS weight FROM smart_engagements WHERE epoch_id=$1 AND ($2::timestamptz IS NULL OR created_at <= $2)",
    [epochId, cutoff ?? null],
  );
  const byTarget = new Map<string, Array<{ engager: string; weight: number }>>();
  for (const r of rows) {
    const list = byTarget.get(r.target_creator_id) ?? [];
    list.push({ engager: r.engager_id, weight: r.weight });
    byTarget.set(r.target_creator_id, list);
  }
  return new Map([...byTarget].map(([id, items]) => [id, smartEngagementScore(items)]));
}

/** Provisional mindshare for an open epoch (up to `cutoff` when given): points share blended with smart engagement share. */
export async function liveMindshare(q: Queryable, epochId: number, cutoff?: Date) {
  const pts = await many<{ creator_id: string; points: number[] }>(
    q,
    `SELECT creator_id, array_agg(final_points::float8) AS points FROM submissions
     WHERE epoch_id=$1 AND status IN ${COUNTED} AND ($2::timestamptz IS NULL OR COALESCE(scored_at, submitted_at) <= $2) GROUP BY creator_id`,
    [epochId, cutoff ?? null],
  );
  const smart = await smartEngagementByCreator(q, epochId, cutoff);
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

interface SyncRow {
  creator_id: string;
  rank: number;
  tier: number;
  total_points: number;
  posts: number;
  epoch_points: number;
  smart_engagement: number;
  mindshare_bps: number;
  address: string;
  display_name: string | null;
  avatar_media_id: string | null;
  x_handle: string | null;
  x_avatar: string | null;
  prev_rank: number | null;
  prev_tier: number | null;
}

/** One stored sync with each row's place at the sync before it. Profile fields (name, handle, picture) are read live. */
async function readSync(q: Queryable, slot: Date) {
  const head = await one<{ cutoff_at: Date; epoch_id: number; ranked: number }>(q, "SELECT cutoff_at, epoch_id, ranked FROM leaderboard_syncs WHERE slot_at=$1", [slot]);
  const prevSlot = await one<{ slot_at: Date }>(q, "SELECT slot_at FROM leaderboard_syncs WHERE slot_at < $1 ORDER BY slot_at DESC LIMIT 1", [slot]);
  const rows = await many<SyncRow>(
    q,
    `SELECT r.creator_id, r.rank, r.tier, r.total_points::float8 AS total_points, r.posts, r.epoch_points::float8 AS epoch_points,
       r.smart_engagement::float8 AS smart_engagement, r.mindshare_bps,
       c.rialo_address AS address, c.display_name, c.avatar_media_id,
       xi.handle AS x_handle, xi.avatar_url AS x_avatar,
       p.rank AS prev_rank, p.tier AS prev_tier
     FROM leaderboard_rows r JOIN creators c ON c.id=r.creator_id
     LEFT JOIN LATERAL (SELECT si.handle, si.avatar_url FROM social_identities si
       WHERE si.creator_id=c.id AND si.platform='x_manual' AND si.is_active AND si.proof_method='${X_OAUTH}' ORDER BY si.verified_at DESC LIMIT 1) xi ON TRUE
     LEFT JOIN leaderboard_rows p ON p.slot_at=$2 AND p.creator_id=r.creator_id
     WHERE r.slot_at=$1 AND NOT c.is_suspended
     ORDER BY r.rank, r.total_points DESC, c.rialo_address`,
    [slot, prevSlot?.slot_at ?? null],
  );
  return { cutoff: head?.cutoff_at ?? slot, epochId: head?.epoch_id ?? 1, ranked: head?.ranked ?? 0, hasPrevious: Boolean(prevSlot), rows };
}

function entryOf(r: SyncRow, hasPrevious: boolean) {
  return {
    rank: r.rank,
    /** Places gained (+) or lost (−) since the previous sync; null when the creator is new to the board. */
    change: hasPrevious && r.prev_rank !== null ? r.prev_rank - r.rank : null,
    isNew: hasPrevious && r.prev_rank === null,
    prevTier: r.prev_tier,
    address: r.address,
    displayName: r.display_name,
    xHandle: r.x_handle,
    avatarUrl: mediaUrl(r.avatar_media_id) ?? r.x_avatar,
    tier: r.tier,
    tierName: tierName(r.tier),
    totalPoints: Math.round(r.total_points * 10) / 10,
    posts: r.posts,
    epochPoints: Math.round(r.epoch_points * 10) / 10,
    smartEngagement: r.smart_engagement,
    mindshareBps: r.mindshare_bps,
  };
}

/** Live all-time points for one creator: what the next sync will count. */
async function livePoints(q: Queryable, creatorId: string) {
  const r = await one<{ pts: number }>(q, `SELECT COALESCE(SUM(final_points),0)::float8 AS pts FROM submissions WHERE creator_id=$1 AND status IN ${COUNTED}`, [creatorId]);
  return r?.pts ?? 0;
}

/** Public leaderboard: the latest 6-hour sync, with movement since the sync before it. */
export async function leaderboard(ctx: Ctx, opts: { limit?: number; offset?: number; me?: string | null } = {}) {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const slot = await syncLeaderboard(ctx);
  const s = await readSync(ctx.db, slot);
  const mineRow = opts.me ? s.rows.find((r) => r.creator_id === opts.me) : undefined;
  const entries = s.rows.map((r) => entryOf(r, s.hasPrevious));
  const moved = entries.filter((e) => e.change !== null && e.change !== 0);
  let pending: { livePoints: number; syncedPoints: number } | null = null;
  if (opts.me) {
    const live = await livePoints(ctx.db, opts.me);
    pending = { livePoints: Math.round(live * 10) / 10, syncedPoints: mineRow ? Math.round(mineRow.total_points * 10) / 10 : 0 };
  }
  return {
    epochId: s.epochId,
    ranked: s.ranked,
    sync: syncInfo(slot, s.cutoff),
    movement: {
      compared: s.hasPrevious,
      up: moved.filter((e) => e.change! > 0).length,
      down: moved.filter((e) => e.change! < 0).length,
      new: entries.filter((e) => e.isNew).length,
      tierUps: entries.filter((e) => e.prevTier !== null && e.tier > e.prevTier).length,
    },
    tiers: tierTable(s.ranked),
    smartEngagement: { tierWeight: SMART_ENGAGEMENT.tierWeight, kindWeight: SMART_ENGAGEMENT.kindWeight, mindshareWeight: SMART_ENGAGEMENT.mindshareWeight },
    entries: entries.slice(offset, offset + limit),
    me: mineRow ? entryOf(mineRow, s.hasPrevious) : null,
    pending,
  };
}

/** Rank and tier at the latest sync, live points, and the next-tier target for one creator (Passport, profile). */
export async function standing(ctx: Ctx, creatorId: string) {
  const slot = await syncLeaderboard(ctx);
  const [s, live] = await Promise.all([readSync(ctx.db, slot), livePoints(ctx.db, creatorId)]);
  const r = s.rows.find((x) => x.creator_id === creatorId);
  const tier = r?.tier ?? 0;
  const pointsAtRank = (rank: number) => {
    const hit = s.rows.filter((x) => x.rank <= rank).sort((a, b) => b.rank - a.rank)[0];
    return hit ? hit.total_points : null;
  };
  return {
    rank: r?.rank ?? 0,
    ranked: s.ranked,
    tier,
    tierName: tierName(tier),
    totalPoints: Math.round(live * 10) / 10,
    syncedPoints: Math.round((r?.total_points ?? 0) * 10) / 10,
    change: r && s.hasPrevious && r.prev_rank !== null ? r.prev_rank - r.rank : null,
    isNew: Boolean(r && s.hasPrevious && r.prev_rank === null),
    sync: syncInfo(slot, s.cutoff),
    next: nextTierTarget({ tier, points: live, ranked: s.ranked, pointsAtRank }),
  };
}

/**
 * Circles: creators joined by smart engagement (a reply or quote on another creator's scored post),
 * up to the latest sync. Ranked by the members' combined points at that sync; named after the member with the most.
 */
export async function circles(ctx: Ctx, opts: { me?: string | null } = {}) {
  const slot = await syncLeaderboard(ctx);
  const s = await readSync(ctx.db, slot);
  const edges = await many<{ from: string; to: string }>(ctx.db, "SELECT engager_id AS from, target_creator_id AS to FROM smart_engagements WHERE created_at <= $1", [s.cutoff]);
  const byId = new Map(s.rows.map((r) => [r.creator_id, r]));
  const groups = groupCircles(edges)
    .map((g) => {
      const members = g.members
        .map((id) => byId.get(id))
        .filter((r): r is SyncRow => Boolean(r))
        .sort((a, b) => b.total_points - a.total_points || a.address.localeCompare(b.address));
      const totalPoints = members.reduce((sum, m) => sum + m.total_points, 0);
      return { ids: members.map((m) => m.creator_id), members, links: g.links, interactions: g.interactions, totalPoints };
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
      avatarUrl: mediaUrl(m.avatar_media_id) ?? m.x_avatar,
      tier: m.tier,
      tierName: tierName(m.tier),
      totalPoints: Math.round(m.total_points * 10) / 10,
    })),
  }));
  const mineIdx = opts.me ? groups.findIndex((g) => g.ids.includes(opts.me!)) : -1;
  return { circles: out, mine: mineIdx >= 0 ? out[mineIdx]! : null, linkedCreators: groups.reduce((sum, g) => sum + g.members.length, 0), sync: syncInfo(slot, s.cutoff) };
}
