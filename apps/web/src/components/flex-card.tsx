"use client";

import type { CSSProperties } from "react";
import { FLEX_INK as K, FLEX_TIER_INK, flexPoints, type FlexData } from "@/lib/flex";
import { NumberTicker } from "./fx";

/**
 * The flex card on the page. Same layout as the PNG (app/card/[key]/route.tsx), measured in container
 * units so it stays exact at any width: 1200 card pixels = 100cqw.
 */
const u = (px: number) => `${(px / 12).toFixed(4)}cqw`;

export function FlexCard({ f, avatarSrc }: { f: FlexData; avatarSrc: string | null }) {
  const tone = FLEX_TIER_INK[f.tier] ?? FLEX_TIER_INK[0];
  const mono: CSSProperties = { fontFamily: "var(--font-mono)", fontWeight: 500, letterSpacing: u(2), textTransform: "uppercase" };
  const stats: Array<[string, React.ReactNode]> = [
    ["Rank", f.rank > 0 ? <>#<NumberTicker value={f.rank} /> of {f.ranked}</> : "Not yet"],
    ["Points", <NumberTicker key="p" value={f.points} format={flexPoints} />],
    ["Posts scored", <NumberTicker key="n" value={f.posts} />],
    ["Mindshare", f.mindshare],
  ];
  return (
    <div className="w-full" style={{ containerType: "inline-size" }}>
      <div
        data-fx="reveal"
        className="relative flex aspect-[1200/630] w-full flex-col overflow-hidden"
        style={{ background: K.ground, color: K.text, padding: `${u(52)} ${u(64)} ${u(48)}`, borderRadius: u(22), lineHeight: 1.2 }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center" style={{ gap: u(14) }}>
            <svg viewBox="0 0 32 32" style={{ width: u(40), height: u(40) }} aria-hidden>
              <rect width="32" height="32" rx="7" fill={K.text} />
              <g transform="translate(5 5) scale(1.375)">
                <circle cx="4.2" cy="6.2" r="2" fill={K.ground} />
                <path d="M.8 13.4a3.4 3.2 0 0 1 6.8 0z" fill={K.ground} />
                <path d="M6.4 6.2h3.2" stroke={K.ground} strokeWidth="1.2" />
                <circle cx="11.8" cy="6.2" r="2" fill="#087a71" />
                <path d="M8.4 13.4a3.4 3.2 0 0 1 6.8 0z" fill="#087a71" />
              </g>
            </svg>
            <span style={{ fontSize: u(30), fontWeight: 600 }}>RialFi</span>
          </div>
          <span style={{ ...mono, fontSize: u(20), color: K.muted }}>{f.memberNo ? `Creator No. ${f.memberNo}` : "Creator"}</span>
        </div>

        <div className="flex flex-1" style={{ marginTop: u(44) }}>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center" style={{ gap: u(30) }}>
              {avatarSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarSrc} alt="" className="shrink-0 object-cover" style={{ width: u(128), height: u(128), borderRadius: u(26) }} />
              ) : (
                <div className="grid shrink-0 place-items-center font-bold" style={{ width: u(128), height: u(128), borderRadius: u(26), background: K.panel, border: `${u(2)} solid ${K.line}`, fontSize: u(58), color: tone }}>
                  {f.name.replace(/^@/, "").charAt(0).toUpperCase()}
                </div>
              )}
              <div className="flex min-w-0 flex-col" style={{ gap: u(6) }}>
                <span className="truncate font-bold" style={{ fontSize: u(58), letterSpacing: u(-1.5), lineHeight: 1.05 }}>
                  {f.name}
                </span>
                {f.handle && <span style={{ fontSize: u(28), color: K.muted }}>@{f.handle}</span>}
              </div>
            </div>
            <div className="flex flex-col" style={{ marginTop: u(40) }}>
              <span style={{ ...mono, fontSize: u(18), color: K.faint }}>Tier</span>
              <span data-fx="title" className="font-bold" style={{ fontSize: u(92), letterSpacing: u(-3), lineHeight: 1, color: tone, marginTop: u(6) }}>
                {f.tierName}
              </span>
            </div>
          </div>
          <div data-fx="ladder" aria-hidden className="flex items-end self-end" style={{ gap: u(14), height: u(300), marginBottom: u(4) }}>
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <span key={i} style={{ width: u(30), height: u(70 + i * 38), borderRadius: u(5), background: i <= f.tier ? tone : K.line }} />
            ))}
          </div>
        </div>

        <dl data-fx="cols" className="flex" style={{ borderTop: `${u(2)} solid ${K.line}`, marginTop: u(34), paddingTop: u(22) }}>
          {stats.map(([label, value]) => (
            <div key={label} className="flex flex-1 flex-col" style={{ gap: u(6) }}>
              <dt style={{ ...mono, fontSize: u(16), color: K.faint }}>{label}</dt>
              <dd className="font-semibold" style={{ fontSize: u(40), letterSpacing: u(-1) }}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <div className="flex justify-between" style={{ marginTop: u(20), fontSize: u(20), color: K.muted }}>
          <span>
            <span style={{ color: f.xAuthorized ? K.teal : K.muted }}>{f.xAuthorized ? "Signed in with X" : "Not signed in with X"}</span> · Member since {f.since}
          </span>
          <span>{f.url.replace(/^https?:\/\//, "")}</span>
        </div>
      </div>
    </div>
  );
}
