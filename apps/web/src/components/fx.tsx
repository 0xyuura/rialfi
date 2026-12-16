"use client";

/* Effects adapted from the design references (DESIGN.md, revision 2), rebuilt here without dependencies:
   Spotlight (magicui Magic Card / reactbits Spotlight Card), NumberTicker (magicui Number Ticker / reactbits
   Count Up), Avatar (generated from the wallet address) and TierChip (one colour per tier). */

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { cx } from "./ui";

/** Sets the pointer position as CSS variables so `.fx-spot` can draw its light there. */
export function spotlight(e: PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  el.style.setProperty("--mx", `${e.clientX - r.left}px`);
  el.style.setProperty("--my", `${e.clientY - r.top}px`);
}

/** A panel with a light that follows the pointer. Use it on things you open or act on. */
export function SpotlightCard({ children, className, as: As = "div", style }: { children: ReactNode; className?: string; as?: "div" | "article" | "section" | "li"; style?: CSSProperties }) {
  return (
    <As onPointerMove={spotlight} style={style} className={cx("fx-spot rounded-[var(--radius-panel)] border border-line bg-surface shadow-[var(--shadow-panel)]", className)}>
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

/** A round avatar generated from the wallet address, with the creator's initial on it. */
export function Avatar({ seed, label, size = 36, className }: { seed: string; label: string; size?: number; className?: string }) {
  const h = hash(seed.toLowerCase());
  const a = h % 360;
  const b = (a + 40 + ((h >> 9) % 80)) % 360;
  const initial = label.replace(/^@/, "").charAt(0).toUpperCase() || "?";
  return (
    <span
      aria-hidden
      className={cx("grid shrink-0 place-items-center rounded-full font-display font-bold text-white ring-2 ring-surface", className)}
      style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(135deg, oklch(0.62 0.15 ${a}), oklch(0.5 0.16 ${b}))` }}
    >
      {initial}
    </span>
  );
}

/** One colour per tier, from Spark (quiet) to Apex (cobalt). */
const TIER_TONE: Record<number, string> = {
  0: "bg-sunken text-faint",
  1: "bg-sunken text-muted",
  2: "bg-amber-soft text-amber",
  3: "bg-teal-soft text-teal",
  4: "bg-violet-soft text-violet",
  5: "bg-cobalt-soft text-cobalt",
};
export const tierTone = (tier: number) => TIER_TONE[tier] ?? TIER_TONE[0]!;

export function TierChip({ tier, name, className }: { tier: number; name: string; className?: string }) {
  return <span className={cx("inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", tierTone(tier), className)}>{name}</span>;
}

/** Section entrance: fades up once on load. `delay` staggers siblings. */
export function Rise({ children, delay = 0, className, as: As = "div" }: { children: ReactNode; delay?: number; className?: string; as?: "div" | "section" | "header" }) {
  return (
    <As className={cx("fx-rise", className)} style={{ "--d": `${delay}ms` } as CSSProperties}>
      {children}
    </As>
  );
}
