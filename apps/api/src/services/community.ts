import { proofSignals } from "./originality";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { ApiError, type Ctx } from "../context";
import { many, one, tx } from "../db";
import { allowedOrigins, SESSION_COOKIE, type ReqLike, type Session } from "./auth";
import { X_OAUTH } from "./identities";

type Member = { id: string; handle: string };
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const memberCookie = (req: ReqLike) =>
  req
    .header("cookie")
    ?.split(/;\s*/)
    .find((p) => p.startsWith(SESSION_COOKIE + "=community."))
    ?.slice(SESSION_COOKIE.length + 1);

export async function communityLogin(ctx: Ctx, user: Member) {
  const token = "community." + randomBytes(32).toString("base64url");
  const expiresAt = new Date(ctx.now().getTime() + ctx.cfg.sessionTtlHours * 3600000);
  await tx(ctx.db, async (c) => {
    await c.query("DELETE FROM community_sessions WHERE expires_at<=$1", [ctx.now()]);
    await c.query("INSERT INTO community_members(x_id,handle) VALUES ($1,$2) ON CONFLICT(x_id) DO UPDATE SET handle=EXCLUDED.handle", [
      user.id,
      user.handle,
    ]);
    await c.query("INSERT INTO community_sessions(digest,member,expires_at) VALUES ($1,$2,$3)", [digest(token), user.id, expiresAt]);
  });
  return { token, expiresAt };
}

// A community token never passes wallet JWT verification. A linked identity must use its normal session.
export async function communitySession(ctx: Ctx, req: ReqLike, logout = false) {
  const token = memberCookie(req);
  if (!token) return null;
  if (req.method !== "GET" && !allowedOrigins(ctx, req).includes((req.header("origin") ?? "").replace(/\/$/, "")))
    throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "Use RialFi to manage your account.");
  if (logout) {
    await ctx.db.query("DELETE FROM community_sessions WHERE digest=$1", [digest(token)]);
    return null;
  }
  return one<Member>(
    ctx.db,
    `SELECT m.x_id AS id,m.handle FROM community_members m JOIN community_sessions s ON s.member=m.x_id
   WHERE s.digest=$1 AND s.expires_at>$2 AND NOT EXISTS (
   SELECT 1 FROM social_identities si WHERE si.platform='x_manual' AND si.proof_method=$3 AND si.is_active AND si.platform_user_id=m.x_id)`,
    [digest(token), ctx.now(), X_OAUTH],
  );
}

export async function linkedMember(ctx: Ctx, s: Session) {
  const member = await one<Member>(
    ctx.db,
    `SELECT si.platform_user_id AS id,si.handle FROM social_identities si JOIN creators c ON c.id=si.creator_id WHERE si.creator_id=$1 AND si.platform='x_manual' AND si.is_active AND si.proof_method=$2 AND NOT c.is_suspended`,
    [s.creatorId, X_OAUTH],
  );
  if (!member) throw new ApiError(403, "NEED_X", "Verify your X account on your profile first.");
  return member;
}

const input = z
  .object({
    kind: z.enum(["Code", "Tutorial", "Demo", "Research", "Translation", "Community"]),
    title: z.string().trim().min(5).max(100),
    description: z.string().trim().min(30).max(800),
    evidence: z.string().trim().max(1000).url(),
  })
  .strict();
export function parseProof(body: unknown) {
  const result = input.safeParse(body);
  if (!result.success)
    throw new ApiError(422, "INVALID_PROOF", "Add a title, 30 to 800 characters about your work and a public HTTPS link.");
  const url = new URL(result.data.evidence);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname.includes(".") ||
    /^\d+(\.\d+){3}$/.test(url.hostname) ||
    /\.(local|localhost|internal)$/.test(url.hostname)
  )
    throw new ApiError(422, "INVALID_LINK", "Use a public HTTPS link without credentials.");
  if (result.data.kind === "Code" && !["github.com", "gitlab.com", "codeberg.org"].includes(url.hostname))
    throw new ApiError(422, "CODE_HOST", "Use a GitHub, GitLab or Codeberg link for code.");
  for (const key of [...url.searchParams.keys()]) if (/^utm_|^(fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  return { ...result.data, evidence: url.href };
}
const columns = "id,kind,title,description,evidence,status,created_at,reviewed_at,review_note";
export async function submitProof(ctx: Ctx, member: Member, body: unknown) {
  const p = parseProof(body);
  return tx(ctx.db, async (c) => {
    await c.query("INSERT INTO community_members(x_id,handle) VALUES ($1,$2) ON CONFLICT(x_id) DO UPDATE SET handle=EXCLUDED.handle", [
      member.id,
      member.handle,
    ]);
    const count = await one<{ n: number }>(
      c,
      "SELECT COUNT(*)::int AS n FROM contributions WHERE member=$1 AND created_at>now()-interval '1 day'",
      [member.id],
    );
    if ((count?.n ?? 0) >= 5) throw new ApiError(429, "LIMIT", "You can send five proofs per day.");
    const row = await one(
      c,
      `INSERT INTO contributions(member,kind,title,description,evidence)
   SELECT $1,$2,$3,$4,$5 WHERE NOT EXISTS(SELECT 1 FROM contributions WHERE status='approved' AND rialfi_evidence(evidence)=rialfi_evidence($5))
   ON CONFLICT DO NOTHING RETURNING ${columns}`,
      [member.id, p.kind, p.title, p.description, p.evidence],
    );
    if (!row) throw new ApiError(409, "DUPLICATE", "This link is already verified or awaiting review.");
    return row;
  });
}
export const mine = (ctx: Ctx, m: Member) =>
  many(ctx.db, `SELECT ${columns} FROM contributions WHERE member=$1 ORDER BY created_at DESC LIMIT 100`, [m.id]);
export const queue = (ctx: Ctx) =>
  many(
    ctx.db,
    `SELECT p.*,m.handle,signals.matches FROM (SELECT * FROM contributions WHERE status='pending' ORDER BY created_at,id LIMIT 100) p JOIN community_members m ON m.x_id=p.member CROSS JOIN LATERAL (${proofSignals}) signals ORDER BY p.created_at,p.id`,
  );
export async function review(ctx: Ctx, id: string, body: unknown) {
  const check = z
    .object({ status: z.enum(["approved", "rejected"]), note: z.string().trim().min(5).max(500), reviewedMatches: z.array(z.uuid()).max(10).optional() })
    .strict()
    .safeParse(body);
  if (!check.success || !z.uuid().safeParse(id).success)
    throw new ApiError(422, "INVALID_REVIEW", "Choose approved or rejected and explain the decision.");
  try {
    return await tx(ctx.db, async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(64712, 2)");
      if (check.data.status === "approved") {
        const row = await one<{ matches: { id: string }[]; taken: boolean }>(c,
          `SELECT signals.matches, EXISTS(SELECT 1 FROM contributions a WHERE a.status='approved'
            AND rialfi_evidence(a.evidence)=rialfi_evidence(p.evidence)) AS taken
           FROM contributions p CROSS JOIN LATERAL (${proofSignals}) signals
           WHERE p.id=$1 AND p.status='pending' FOR UPDATE OF p`, [id]);
        if (row?.taken) throw new ApiError(409, "DUPLICATE", "That evidence has already been approved.");
        const checked = new Set(check.data.reviewedMatches ?? []);
        if (row?.matches.some((m) => !checked.has(m.id)))
          throw new ApiError(409, "REVIEW_MATCHES", "Compare the flagged work, then acknowledge the current match IDs.");
      }
      const item = await one(c,
        `UPDATE contributions SET status=$2,review_note=$3,reviewed_at=now() WHERE id=$1 AND status='pending' RETURNING ${columns}`,
        [id, check.data.status, check.data.note]);
      if (!item) throw new ApiError(409, "CLOSED", "This contribution is no longer pending.");
      return item;
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new ApiError(409, "DUPLICATE", "That work has already been approved.");
    throw e;
  }
}
