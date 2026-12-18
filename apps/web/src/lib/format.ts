import { formatRlo } from "@rialfi/core/client";

export const PLATFORM_NAME: Record<string, string> = { x_manual: "X", bluesky: "Bluesky", farcaster: "Farcaster", threads: "Threads" };
export const DIFFICULTY: Record<string, { label: string; tone: "teal" | "amber" | "cobalt" }> = {
  beginner: { label: "Beginner", tone: "teal" },
  intermediate: { label: "Intermediate", tone: "amber" },
  builder: { label: "Builder", tone: "cobalt" },
};

const LOCALE = "en-US";
export const rlo = (atto: string | bigint | null | undefined) => `${formatRlo(BigInt(atto ?? 0))} $RLO`;
export const shortAddr = (a: string | null | undefined) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const num = (n: number, digits = 0) => n.toLocaleString(LOCALE, { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const pct = (bps: number) => `${(bps / 10_000).toLocaleString(LOCALE, { maximumFractionDigits: 2 })}%`;
/** Weight as a whole percentage, e.g. 0.35 → "35%". */
export const weight = (w: number) => `${Math.round(w * 100)}%`;

/** A date with its year, e.g. 17 Jan 2027. */
export function dateFull(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });
}

export function dateShort(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
}

export function timeLeft(iso: string | null | undefined) {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "closed";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return `${Math.floor(h / 24)} days left`;
  if (h >= 1) return `${h} h left`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min left`;
}

/** "in 3 h", "in 12 min", or "due now": for scheduled events such as the next leaderboard sync. */
export function timeUntil(iso: string | null | undefined) {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "due now";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 1) return `in ${h} h`;
  return `in ${Math.max(1, Math.floor(ms / 60_000))} min`;
}

export const STATUS_COPY: Record<string, { label: string; tone: "teal" | "amber" | "red" | "muted" | "cobalt" }> = {
  pending_fetch: { label: "Fetching post", tone: "muted" },
  evaluating: { label: "Scoring", tone: "cobalt" },
  escalated: { label: "Scoring (5 judges)", tone: "cobalt" },
  scored: { label: "Passed", tone: "teal" },
  finalized: { label: "Final", tone: "teal" },
  gate_failed: { label: "Failed a gate", tone: "red" },
  duplicate_rejected: { label: "Duplicate", tone: "red" },
  rate_limited: { label: "Over daily limit", tone: "amber" },
  disputed: { label: "Under appeal", tone: "amber" },
  revoked: { label: "Revoked", tone: "red" },
};

/** Cut a text excerpt at a word boundary and mark the cut, so it never ends mid-word. */
export function clip(text: string | null | undefined, max = 140) {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:]+$/, "")}…`;
}
