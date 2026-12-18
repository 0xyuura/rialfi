import { ApiError, type Ctx } from "../context";
import { one, tx } from "../db";
import type { Session } from "./auth";

export type MediaKind = "avatar" | "cover";

/** Largest accepted upload per kind. The browser resizes first (avatar 400×400, cover 1500×500), so real files are far smaller. */
export const MEDIA_LIMITS: Record<MediaKind, number> = { avatar: 300 * 1024, cover: 1024 * 1024 };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The image type, read from the file's own first bytes; the declared Content-Type is not trusted. SVG is never accepted. */
export function sniffImage(b: Uint8Array): "image/webp" | "image/jpeg" | "image/png" | null {
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  return null;
}

export function parseKind(raw: string | undefined): MediaKind {
  if (raw === "avatar" || raw === "cover") return raw;
  throw new ApiError(400, "INVALID_KIND", "image kind must be avatar or cover");
}

export const mediaUrl = (id: unknown) => (typeof id === "string" && id ? `/v1/media/${id}` : null);

const column = (kind: MediaKind) => (kind === "avatar" ? "avatar_media_id" : "cover_media_id");

export async function uploadMedia(ctx: Ctx, s: Session, kind: MediaKind, bytes: Uint8Array) {
  if (bytes.length === 0) throw new ApiError(400, "EMPTY_FILE", "the image is empty");
  if (bytes.length > MEDIA_LIMITS[kind]) throw new ApiError(413, "FILE_TOO_LARGE", `the ${kind} can be at most ${Math.round(MEDIA_LIMITS[kind] / 1024)} KB`);
  const mime = sniffImage(bytes);
  if (!mime) throw new ApiError(415, "UNSUPPORTED_IMAGE", "use a JPEG, PNG or WebP image");
  // One upload at a time per creator, so parallel uploads cannot delete the image the profile points at.
  const row = await tx(ctx.db, async (c) => {
    await c.query("SELECT 1 FROM creators WHERE id=$1 FOR UPDATE", [s.creatorId]);
    const r = await one<{ id: string }>(
      c,
      "INSERT INTO creator_media(creator_id, kind, mime, bytes, byte_size) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [s.creatorId, kind, mime, Buffer.from(bytes), bytes.length],
    );
    await c.query(`UPDATE creators SET ${column(kind)}=$2, updated_at=NOW() WHERE id=$1`, [s.creatorId, r!.id]);
    await c.query("DELETE FROM creator_media WHERE creator_id=$1 AND kind=$2 AND id<>$3", [s.creatorId, kind, r!.id]);
    return r!;
  });
  return { kind, url: mediaUrl(row.id) };
}

export async function removeMedia(ctx: Ctx, s: Session, kind: MediaKind) {
  await ctx.db.query(`UPDATE creators SET ${column(kind)}=NULL, updated_at=NOW() WHERE id=$1`, [s.creatorId]);
  await ctx.db.query("DELETE FROM creator_media WHERE creator_id=$1 AND kind=$2", [s.creatorId, kind]);
  return { kind, url: null };
}

export async function readMedia(ctx: Ctx, id: string) {
  if (!UUID.test(id)) throw new ApiError(404, "NOT_FOUND", "no such image");
  const row = await one<{ mime: string; bytes: Buffer }>(ctx.db, "SELECT mime, bytes FROM creator_media WHERE id=$1", [id]);
  if (!row) throw new ApiError(404, "NOT_FOUND", "no such image");
  return row;
}
