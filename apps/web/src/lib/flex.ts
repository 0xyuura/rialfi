/**
 * The flex card: what a creator registered on RialFi can show off, built from their public profile only.
 * The page (components/flex-card.tsx) and the shared PNG (app/card/[key]/route.tsx) draw the same fields.
 */
import type { Profile } from "./api";
import { pct } from "./format";

/** Tier colours on the card's ink ground (the dark theme's values), Unranked to Legend. */
export const FLEX_TIER_INK = ["#687079", "#99a1aa", "#b8c4d3", "#efb553", "#63d18f", "#8396ff", "#b49dff"] as const;
export const FLEX_INK = { ground: "#0b0d10", panel: "#101318", line: "#232930", text: "#eef0f2", muted: "#99a1aa", faint: "#687079", teal: "#4fd1c5" } as const;

export interface FlexData {
  key: string;
  name: string;
  handle: string | null;
  xAuthorized: boolean;
  avatar: string | null;
  tier: number;
  tierName: string;
  rank: number;
  ranked: number;
  points: number;
  posts: number;
  mindshare: string;
  memberNo: string | null;
  since: string;
  url: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function flexOf(p: Profile, siteHost: string): FlexData {
  const key = p.xHandle ?? p.address;
  const d = new Date(p.memberSince);
  return {
    key,
    name: p.xName ?? p.displayName ?? (p.xHandle ? `@${p.xHandle}` : `${p.address.slice(0, 6)}…${p.address.slice(-4)}`),
    handle: p.xHandle,
    xAuthorized: p.xAuthorized,
    avatar: p.avatarUrl,
    tier: p.tier,
    tierName: p.tierName,
    rank: p.ranking.rank,
    ranked: p.ranking.ranked,
    points: p.ranking.totalPoints,
    posts: p.scoredPosts,
    mindshare: pct(p.currentEpoch.mindshareBps),
    memberNo: p.memberNumber ? String(p.memberNumber).padStart(4, "0") : null,
    since: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
    url: `${siteHost}/u/${key}`,
  };
}

/** Points as the board prints them: one decimal, thousands grouped. */
export const flexPoints = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The post text for "Share on X". The card itself travels as the link's preview image. */
export function flexShareText(f: FlexData) {
  const standing = f.rank > 0 ? `${f.tierName}, #${f.rank} of ${f.ranked} on the RialFi leaderboard` : "on RialFi, the reputation layer for @RialoHQ creators";
  return `My creator card: ${standing}.`;
}
