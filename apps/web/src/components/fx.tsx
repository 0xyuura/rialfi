"use client";

/* Board pieces (DESIGN.md, revisions 4 and 7): the panel outline, the rolling figure, Avatar generated from the
   wallet address, and TierChip, which shows the tier as a name and a six-step ladder that climbs into place. */

import type { CSSProperties, ReactNode } from "react";
import { Trace, cx } from "./ui";
export { Trace };

/** A panel you open or act on: it draws its outline once, then the border darkens under the pointer. */
export function SpotlightCard({ children, className, as: As = "div", style }: { children: ReactNode; className?: string; as?: "div" | "article" | "section" | "li"; style?: CSSProperties }) {
  return (
    <As data-fx="frame" style={style} className={cx("relative rounded-[var(--radius-panel)] border border-line bg-surface transition-colors duration-[120ms] hover:border-line-strong", className)}>
      {children}
      <Trace />
    </As>
  );
}

/** Each digit of a real figure rolls up to its value, like a counter, the first time it is on screen, and again
 *  whenever the value changes. The last two digits turn once more than the rest. Screen readers get the value. */
export function NumberTicker({ value, format = (n) => String(Math.round(n)), className }: { value: number; format?: (n: number) => string; duration?: number; className?: string }) {
  const final = format(value);
  const chars = [...final];
  let digitsLeft = chars.filter((c) => c >= "0" && c <= "9").length;
  let d = 0;
  return (
    <span data-fx="odo" className={cx("num", className)}>
      <span aria-hidden className="odo-row">
        {chars.map((c, i) => {
          const fromRight = chars.length - i;
          if (c < "0" || c > "9") return <span key={`c${fromRight}`} className="odo-ch">{c}</span>;
          const n = Number(c);
          const t = digitsLeft-- <= 2 ? n + 10 : n;
          const delay = [0, 60, 110, 150, 180, 200, 215, 225][Math.min(d++, 7)];
          return (
            <span key={`d${fromRight}`} className="odo">
              <span className="odo-strip" style={{ "--t": t, "--dl": `${delay}ms` } as CSSProperties}>
                {DIGITS}
              </span>
            </span>
          );
        })}
      </span>
      <span className="sr-only">{final}</span>
    </span>
  );
}
const DIGITS = Array.from({ length: 20 }, (_, i) => <span key={i}>{i % 10}</span>);

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The main colour of a creator's avatar, reused to key that creator in charts. */
export function avatarColor(seed: string) {
  return `oklch(0.62 0.15 ${hash(seed.toLowerCase()) % 360})`;
}

/** The creator's uploaded picture, or a square generated from the wallet address with their initial on it. */
export function Avatar({ seed, label, size = 36, className, src }: { seed: string; label: string; size?: number; className?: string; src?: string | null }) {
  if (src)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" aria-hidden width={size} height={size} className={cx("shrink-0 bg-sunken object-cover", className)} style={{ width: size, height: size, borderRadius: Math.max(4, size * 0.22) }} />
    );
  const h = hash(seed.toLowerCase());
  const a = h % 360;
  const b = (a + 40 + ((h >> 9) % 80)) % 360;
  const initial = label.replace(/^@/, "").charAt(0).toUpperCase() || "?";
  return (
    <span
      aria-hidden
      className={cx("grid shrink-0 place-items-center font-semibold text-white", className)}
      style={{ width: size, height: size, borderRadius: Math.max(4, size * 0.22), fontSize: size * 0.44, background: `linear-gradient(160deg, oklch(0.6 0.14 ${a}), oklch(0.48 0.14 ${b}))` }}
    >
      {initial}
    </span>
  );
}

/** One colour per tier, named by the tier itself: Stone grey up to Legend violet. */
const TIER_TONE: Record<number, string> = {
  0: "bg-sunken text-faint",
  1: "bg-sunken text-muted",
  2: "bg-silver-soft text-silver",
  3: "bg-amber-soft text-amber",
  4: "bg-emerald-soft text-emerald",
  5: "bg-cobalt-soft text-cobalt",
  6: "bg-violet-soft text-violet",
};
export const tierTone = (tier: number) => TIER_TONE[tier] ?? TIER_TONE[0]!;

/** The tier as the board shows it: a six-step ladder filled to the tier, then its name. */
export function TierChip({ tier, name, className }: { tier: number; name: string; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-[4px] py-0.5 pl-1.5 pr-2 text-xs font-medium", tierTone(tier), className)}>
      <TierLadder tier={tier} />
      {name}
    </span>
  );
}

export function TierLadder({ tier, className }: { tier: number; className?: string }) {
  return (
    <span aria-hidden data-fx="ladder" className={cx("inline-flex h-2.5 items-end gap-[1.5px]", className)}>
      {[1, 2, 3, 4, 5, 6].map((i) => (
        <span key={i} className={cx("w-[2.5px] rounded-[1px] bg-current", i > tier && "opacity-25")} style={{ height: `${25 + i * 12.5}%` }} />
      ))}
    </span>
  );
}
