"use client";

/* Board pieces (DESIGN.md, revision 4): NumberTicker for real figures, Avatar generated from the wallet
   address, and TierChip, which shows the tier as a name and a six-step ladder. */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cx } from "./ui";

/** A panel you open or act on: the border darkens under the pointer, nothing else moves. */
export function SpotlightCard({ children, className, as: As = "div", style }: { children: ReactNode; className?: string; as?: "div" | "article" | "section" | "li"; style?: CSSProperties }) {
  return (
    <As style={style} className={cx("rounded-[var(--radius-panel)] border border-line bg-surface transition-colors duration-[120ms] hover:border-line-strong", className)}>
      {children}
    </As>
  );
}

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A real figure that counts up once when it scrolls into view. Screen readers get the final value only. */
export function NumberTicker({ value, format = (n) => String(Math.round(n)), duration = 1100, className }: { value: number; format?: (n: number) => string; duration?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) {
      setShown(value);
      return;
    }
    let raf = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        const t0 = performance.now();
        const tick = (t: number) => {
          const p = Math.min(1, (t - t0) / duration);
          setShown(value * (1 - Math.pow(1 - p, 3)));
          if (p < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value, duration]);
  const final = format(value);
  return (
    <span ref={ref} className={cx("num", className)}>
      <span aria-hidden className="inline-grid">
        {/* The final value reserves the width so the layout never jumps while counting. */}
        <span className="invisible col-start-1 row-start-1">{final}</span>
        <span className="col-start-1 row-start-1">{format(shown ?? 0)}</span>
      </span>
      <span className="sr-only">{final}</span>
    </span>
  );
}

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
    <span aria-hidden className={cx("inline-flex h-2.5 items-end gap-[1.5px]", className)}>
      {[1, 2, 3, 4, 5, 6].map((i) => (
        <span key={i} className={cx("w-[2.5px] rounded-[1px] bg-current", i > tier && "opacity-25")} style={{ height: `${25 + i * 12.5}%` }} />
      ))}
    </span>
  );
}

/** Section entrance: fades up once on load. `delay` staggers siblings. */
export function Rise({ children, delay = 0, className, as: As = "div" }: { children: ReactNode; delay?: number; className?: string; as?: "div" | "section" | "header" }) {
  return (
    <As className={cx("fx-rise", className)} style={{ "--d": `${delay}ms` } as CSSProperties}>
      {children}
    </As>
  );
}
