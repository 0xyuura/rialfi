import { tierName } from "@rialfi/core";
import type { Ctx } from "../context";
import { many } from "../db";
import { mediaUrl } from "./media";
import { X_OAUTH } from "./identities";

interface Hit {
  handle: string;
  x_name: string | null;
  display_name: string | null;
  avatar_media_id: string | null;
  x_avatar: string | null;
  tier: number;
  rank: number | null;
  total_points: number | null;
}

/**
 * Finds creators signed in with X by username or display name (theirs on RialFi or on X).
 * An exact username comes first, then names that start with the query, then the rest by rank.
 */
export async function searchCreators(ctx: Ctx, raw: string, limitRaw?: number) {
  const q = raw.trim().replace(/^@/, "").slice(0, 40);
  if (!q) return { query: q, results: [] };
  const limit = Math.min(20, Math.max(1, limitRaw || 8));
  const like = q.replace(/[\\%_]/g, (m) => `\\${m}`);
  const rows = await many<Hit>(
    ctx.db,
    `SELECT xi.handle, xi.display_name AS x_name, c.display_name, c.avatar_media_id, xi.avatar_url AS x_avatar, c.current_tier AS tier,
       lr.rank, lr.total_points::float8 AS total_points
     FROM creators c
     JOIN LATERAL (SELECT si.handle, si.display_name, si.avatar_url FROM social_identities si
       WHERE si.creator_id=c.id AND si.platform='x_manual' AND si.is_active AND si.proof_method='${X_OAUTH}' ORDER BY si.verified_at DESC LIMIT 1) xi ON TRUE
     LEFT JOIN leaderboard_rows lr ON lr.creator_id=c.id AND lr.slot_at=(SELECT max(slot_at) FROM leaderboard_syncs)
     WHERE NOT c.is_suspended
       AND (xi.handle ILIKE '%'||$1||'%' OR xi.display_name ILIKE '%'||$1||'%' OR c.display_name ILIKE '%'||$1||'%')
     ORDER BY (lower(xi.handle)=lower($2)) DESC,
       (xi.handle ILIKE $1||'%' OR xi.display_name ILIKE $1||'%' OR c.display_name ILIKE $1||'%') DESC,
       lr.rank NULLS LAST, lower(xi.handle)
     LIMIT $3`,
    [like, q, limit],
  );
  return {
    query: q,
    results: rows.map((r) => ({
      handle: r.handle,
      displayName: r.display_name ?? r.x_name,
      avatarUrl: mediaUrl(r.avatar_media_id) ?? r.x_avatar,
      tier: r.tier,
      tierName: tierName(r.tier),
      rank: r.rank,
      totalPoints: r.total_points === null ? null : Math.round(r.total_points * 10) / 10,
    })),
  };
}
