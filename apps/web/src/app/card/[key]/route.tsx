/**
 * The flex card as a 1200×630 PNG: the image X shows under a shared profile link, and the "Download PNG" file.
 * Data comes from the public profile; pictures are fetched here and inlined, so the renderer never calls out.
 */
import { ImageResponse } from "next/og";
import type { Profile } from "@/lib/api";
import { FLEX_INK as K, FLEX_TIER_INK, flexOf, flexPoints, type FlexData } from "@/lib/flex";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787";

/** On Vercel the API lives in this app, so call it in-process; locally it is its own server. */
async function apiGet(path: string): Promise<Response> {
  if (API.startsWith("/")) {
    const { handle } = await import("@rialfi/api/vercel");
    return handle(new Request(`http://internal${path}`));
  }
  return fetch(`${API}${path}`, { cache: "no-store" });
}

async function dataUri(src: string | null): Promise<string | null> {
  if (!src) return null;
  try {
    const res = src.startsWith("/") ? await apiGet(src) : await fetch(src, { signal: AbortSignal.timeout(4000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(png|jpe?g|webp|gif)/.test(type)) return null;
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

/** Geist from Google Fonts, kept for the life of the function; without it the renderer's own Geist Regular is used. */
let fonts: Promise<Array<{ name: string; data: ArrayBuffer; weight: 400 | 500 | 600 | 700 }>> | null = null;
function loadFonts() {
  fonts ??= (async () => {
    const css = await (await fetch("https://fonts.googleapis.com/css2?family=Geist:wght@400;600;700&family=Geist+Mono:wght@500", { signal: AbortSignal.timeout(4000) })).text();
    const faces = [...css.matchAll(/font-family: '([^']+)';\s*font-style: normal;\s*font-weight: (\d+);[^}]*?src: url\((https:[^)]+\.ttf)\)/g)];
    return Promise.all(
      faces.map(async ([, name, weight, url]) => ({ name: name!, weight: Number(weight) as 400, data: await (await fetch(url!, { signal: AbortSignal.timeout(4000) })).arrayBuffer() })),
    );
  })().catch(() => {
    fonts = null;
    return [];
  });
  return fonts;
}

const MARK = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#eef0f2"/><g transform="translate(5 5) scale(1.375)"><circle cx="4.2" cy="6.2" r="2" fill="#0b0d10"/><path d="M.8 13.4a3.4 3.2 0 0 1 6.8 0z" fill="#0b0d10"/><path d="M6.4 6.2h3.2" stroke="#0b0d10" stroke-width="1.2"/><circle cx="11.8" cy="6.2" r="2" fill="#087a71"/><path d="M8.4 13.4a3.4 3.2 0 0 1 6.8 0z" fill="#087a71"/></g></svg>`,
).toString("base64")}`;

const mono = { fontFamily: "Geist Mono", fontWeight: 500, letterSpacing: 2, textTransform: "uppercase" as const };

function Card({ f, avatar }: { f: FlexData; avatar: string | null }) {
  const tone = FLEX_TIER_INK[f.tier] ?? FLEX_TIER_INK[0];
  const stats: Array<[string, string]> = [
    ["Rank", f.rank > 0 ? `#${f.rank} of ${f.ranked}` : "Not yet"],
    ["Points", flexPoints(f.points)],
    ["Posts scored", String(f.posts)],
    ["Mindshare", f.mindshare],
  ];
  return (
    <div style={{ width: 1200, height: 630, display: "flex", flexDirection: "column", background: K.ground, color: K.text, fontFamily: "Geist", padding: "52px 64px 48px", lineHeight: 1.2 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <img src={MARK} width={40} height={40} alt="" />
          <span style={{ fontSize: 30, fontWeight: 600 }}>RialFi</span>
        </div>
        <span style={{ ...mono, fontSize: 20, color: K.muted }}>{f.memberNo ? `Creator No. ${f.memberNo}` : "Creator"}</span>
      </div>

      <div style={{ display: "flex", flex: 1, marginTop: 44 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 30 }}>
            {avatar ? (
              <img src={avatar} width={128} height={128} style={{ borderRadius: 26, objectFit: "cover" }} alt="" />
            ) : (
              <div style={{ width: 128, height: 128, borderRadius: 26, background: K.panel, border: `2px solid ${K.line}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 58, fontWeight: 700, color: tone }}>
                {f.name.replace(/^@/, "").charAt(0).toUpperCase()}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: 58, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1.05, maxWidth: 640 }}>{f.name.length > 22 ? `${f.name.slice(0, 21)}…` : f.name}</span>
              {f.handle && <span style={{ fontSize: 28, color: K.muted }}>@{f.handle}</span>}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 40 }}>
            <span style={{ ...mono, fontSize: 18, color: K.faint }}>Tier</span>
            <span style={{ fontSize: 92, fontWeight: 700, letterSpacing: -3, lineHeight: 1, color: tone, marginTop: 6 }}>{f.tierName}</span>
          </div>
        </div>
        {/* The six-step ladder the board uses for tiers, filled to this creator's tier. */}
        <div style={{ display: "flex", alignItems: "flex-end", gap: 14, height: 300, alignSelf: "flex-end", marginBottom: 4 }}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} style={{ width: 30, height: 70 + i * 38, borderRadius: 5, background: i <= f.tier ? tone : K.line }} />
          ))}
        </div>
      </div>

      <div style={{ display: "flex", borderTop: `2px solid ${K.line}`, marginTop: 34, paddingTop: 22 }}>
        {stats.map(([label, value]) => (
          <div key={label} style={{ display: "flex", flexDirection: "column", flex: 1, gap: 6 }}>
            <span style={{ ...mono, fontSize: 16, color: K.faint }}>{label}</span>
            <span style={{ fontSize: 40, fontWeight: 600, letterSpacing: -1 }}>{value}</span>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 20, fontSize: 20, color: K.muted }}>
        <span style={{ display: "flex", gap: 10 }}>
          <span style={{ color: f.xAuthorized ? K.teal : K.muted }}>{f.xAuthorized ? "Signed in with X" : "Not signed in with X"}</span>
          <span>· Member since {f.since}</span>
        </span>
        <span>{f.url.replace(/^https?:\/\//, "")}</span>
      </div>
    </div>
  );
}

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const res = await apiGet(`/v1/profiles/${encodeURIComponent(decodeURIComponent(key))}`);
  if (!res.ok) return new Response("No creator with that name", { status: 404 });
  const p = (await res.json()) as Profile;
  const origin = new URL(req.url).origin;
  const f = flexOf(p, origin);
  const [avatar, faces] = await Promise.all([dataUri(p.avatarUrl), loadFonts()]);
  const download = new URL(req.url).searchParams.has("download");
  return new ImageResponse(<Card f={f} avatar={avatar} />, {
    width: 1200,
    height: 630,
    fonts: faces.length ? faces.map((x) => ({ name: x.name, data: x.data, weight: x.weight, style: "normal" as const })) : undefined,
    headers: {
      // A card follows the 6-hour board, so a short cache is enough.
      "cache-control": "public, max-age=300, s-maxage=900",
      ...(download ? { "content-disposition": `attachment; filename="rialfi-${f.key}.png"` } : {}),
    },
  });
}
