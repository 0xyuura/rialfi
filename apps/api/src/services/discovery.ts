import { blendedMindshareBps, smartEngagementScore } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many } from "../db";

// Keep historical simulations, contested scores and disconnected accounts out of discovery.
const eligible = `FROM submissions s JOIN creators c ON c.id=s.creator_id
 JOIN social_identities i ON i.id=s.social_identity_id AND i.creator_id=c.id
 JOIN campaigns cp ON cp.id=s.campaign_id
 WHERE i.is_active AND i.platform='x_manual' AND i.proof_method='x_oauth2'
 AND NOT c.is_suspended AND s.snapshot_source='live' AND s.scoring_mode='live'
 AND s.status IN ('scored','finalized') AND s.final_points>0 AND s.scored_at IS NOT NULL`;

type Row = { id: string; handle: string; points: number; posts: number; smart?: number };
type Hit = { id: string; engager: string; weight: number };
export function share(rows: Row[], hits: Hit[]) {
  const byCreator = new Map<string, Hit[]>();
  for (const hit of hits) {
    if (!byCreator.has(hit.id)) byCreator.set(hit.id, []);
    byCreator.get(hit.id)!.push(hit);
  }
  const smart = rows.map((r) => smartEngagementScore(byCreator.get(r.id) ?? []));
  const shares = blendedMindshareBps(
    rows.map((r) => r.points),
    smart,
  );
  return rows
    .map((r, j) => ({ ...r, smart: smart[j]!, share: shares[j]! / 10000 }))
    .sort((a, b) => b.share - a.share || a.handle.localeCompare(b.handle));
}

async function period(ctx: Ctx, from: Date | null, until: Date) {
  const params = [from, until];
  const filter = " AND ($1::timestamptz IS NULL OR s.scored_at>=$1) AND s.scored_at<$2";
  const rows = await many<Row>(
    ctx.db,
    `SELECT c.id,i.handle,sum(s.final_points)::float8 points,count(*)::int posts
 ${eligible}${filter} GROUP BY c.id,i.handle ORDER BY c.id`,
    params,
  );
  const hits = await many<Hit>(
    ctx.db,
    `SELECT e.target_creator_id id,e.engager_id engager,e.weight::float8 weight
 FROM smart_engagements e JOIN creators a ON a.id=e.engager_id WHERE NOT a.is_suspended
 AND ($1::timestamptz IS NULL OR e.created_at>=$1) AND e.created_at<$2
 AND e.target_submission_id IN (SELECT s.id ${eligible}${filter})`,
    params,
  );
  return share(rows, hits);
}
export async function mindshare(ctx: Ctx, window = "7d") {
  const hours = new Map([
    ["24h", 24],
    ["7d", 168],
    ["30d", 720],
    ["all", 0],
  ]).get(window);
  if (hours === undefined) throw new ApiError(400, "WINDOW", "Choose 24h, 7d, 30d or all.");
  const until = ctx.now(),
    span = hours * 3600000;
  const from = span ? new Date(+until - span) : null;
  const [rows, prev, topics] = await Promise.all([
    period(ctx, from, until),
    from ? period(ctx, new Date(+from - span), from) : [],
    many(
      ctx.db,
      `SELECT cp.slug,cp.title,count(*)::int posts,sum(s.final_points)::float8 points
  ${eligible} AND ($1::timestamptz IS NULL OR s.scored_at>=$1) AND s.scored_at<$2
  GROUP BY cp.slug,cp.title ORDER BY points DESC,cp.slug LIMIT 12`,
      [from, until],
    ),
  ]);
  const before = new Map(prev.map((r) => [r.id, r.share]));
  return {
    window,
    until,
    topics,
    creators: rows.length,
    posts: rows.reduce((s, r) => s + r.posts, 0),
    points: rows.reduce((s, r) => s + r.points, 0),
    leaders: rows.slice(0, 100).map(({ id, ...r }) => ({ ...r, change: from ? r.share - (before.get(id) ?? 0) : null })),
  };
}

export async function explore(ctx: Ctx, params: Record<string, string | undefined>) {
  const { sort = "latest", kind = "all", q = "", offset = "0" } = params;
  if (
    !["latest", "quality", "trending"].includes(sort) ||
    !["all", "posts", "proofs"].includes(kind) ||
    q.length > 80 ||
    !/^\d{1,6}$/.test(offset)
  )
    throw new ApiError(400, "FILTER", "Invalid feed filter.");
  const order =
    sort === "quality"
      ? "quality DESC NULLS LAST,"
      : sort === "trending"
        ? "(coalesce(points,0)+1)/power(1+greatest(0,extract(epoch from (now()-published))/3600)/24,1.5) DESC,"
        : "";
  const rows = await many(
    ctx.db,
    `WITH feed AS (
 SELECT s.id,'posts' AS source,i.handle,cp.slug,cp.title,'X post' AS kind,
 left(s.content_text,560) AS excerpt,s.canonical_url AS url,s.scored_at AS published,
 round(s.q_qual::numeric*100)::int AS quality,s.final_points::float8 AS points,true AS linked
 ${eligible} AND s.canonical_url ~ '^https://(www[.])?(x[.]com|twitter[.]com)/'
 UNION ALL
 SELECT p.id,'proofs',coalesce(i.handle,m.handle),NULL,p.title,p.kind,p.description,p.evidence,p.reviewed_at,NULL,NULL,i.id IS NOT NULL
 FROM contributions p JOIN community_members m ON m.x_id=p.member
 LEFT JOIN social_identities i ON i.platform_user_id=m.x_id AND i.is_active AND i.proof_method='x_oauth2' AND i.platform='x_manual'
 LEFT JOIN creators c ON c.id=i.creator_id
 WHERE p.status='approved' AND NOT coalesce(c.is_suspended,false)
 ) SELECT * FROM feed WHERE ($1='all' OR source=$1)
 AND strpos(lower(concat_ws(' ',handle,title,kind,excerpt)),lower($2))>0
 ORDER BY ${order} published DESC,id LIMIT 13 OFFSET $3`,
    [kind, q.trim().replace(/^@/, ""), Number(offset)],
  );
  return { items: rows.slice(0, 12), more: rows.length > 12 };
}
