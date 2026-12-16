"use client";

import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");
export { cx };

type Variant = "primary" | "secondary" | "ghost" | "teal" | "danger";
const VARIANT: Record<Variant, string> = {
  primary: "bg-cobalt text-cobalt-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_8px_20px_-10px_var(--c-cobalt)] hover:brightness-110 active:brightness-95",
  teal: "bg-teal text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2)] hover:brightness-110 dark:text-canvas",
  secondary: "bg-surface text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken",
  ghost: "text-ink hover:bg-sunken",
  danger: "text-red ring-1 ring-inset ring-red/30 hover:bg-red-soft",
};
const SIZE = { sm: "h-8 px-3.5 text-[13px]", md: "h-10 px-5 text-sm", lg: "h-12 px-6 text-[15px]" } as const;
const base = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-[filter,background-color,box-shadow,color]";

/** The arrow on a button that leads somewhere; it moves on hover (DESIGN.md, pill buttons). */
export const Arrow = () => (
  <svg aria-hidden viewBox="0 0 16 16" className="fx-arrow size-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 8h10M9 4l4 4-4 4" />
  </svg>
);

export function Button({ variant = "primary", size = "md", loading, arrow, className, children, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof SIZE; loading?: boolean; arrow?: boolean }) {
  return (
    <button {...rest} disabled={disabled || loading} className={cx(base, "disabled:cursor-not-allowed disabled:opacity-45", SIZE[size], VARIANT[variant], className)}>
      {loading && <Spinner />}
      {children}
      {arrow && !loading && <Arrow />}
    </button>
  );
}

export function ButtonLink({ href, variant = "primary", size = "md", arrow, className, children }: { href: string; variant?: Variant; size?: keyof typeof SIZE; arrow?: boolean; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={cx(base, SIZE[size], VARIANT[variant], className)}>
      {children}
      {arrow && <Arrow />}
    </Link>
  );
}

/** Inline text link with an arrow, for secondary navigation inside content. */
export function TextLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cx("inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-sm font-semibold text-cobalt underline-offset-4 hover:underline", className)}>
      {children} <Arrow />
    </Link>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx("inline-block size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

export function Card({ children, className, as: As = "section" }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" }) {
  return <As className={cx("rounded-[var(--radius-panel)] border border-line bg-surface p-5 shadow-[var(--shadow-panel)] sm:p-6", className)}>{children}</As>;
}

/** Panel heading: a title, an optional one-line explanation, and an optional action on the right. */
export function PanelHead({ title, children, action, id }: { title: string; children?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 id={id} className="scroll-mt-24 text-lg">
          {title}
        </h2>
        {children && <p className="mt-0.5 text-sm text-muted">{children}</p>}
      </div>
      {action}
    </div>
  );
}

export type Tone = "teal" | "amber" | "red" | "muted" | "cobalt";
const TONE: Record<Tone, string> = {
  teal: "bg-teal-soft text-teal",
  amber: "bg-amber-soft text-amber",
  red: "bg-red-soft text-red",
  muted: "bg-sunken text-muted",
  cobalt: "bg-cobalt-soft text-cobalt",
};
export function Badge({ tone = "muted", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold", TONE[tone], className)}>{children}</span>;
}

/** One of at most 3 headline numbers per screen (blueprint §1). */
/** A figure renders in mono; a word (a tier name) does not. `unit` sits after the figure in body type. */
export function Metric({ label, value, unit, hint, text }: { label: string; value: ReactNode; unit?: string; hint?: ReactNode; text?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-sm text-muted">{label}</div>
      <div className="mt-1 truncate">
        <span className={cx("text-2xl sm:text-[2rem]", text ? "font-display font-bold tracking-tight" : "num font-medium tracking-tight")}>{value}</span>
        {unit && <span className="ml-1.5 text-sm text-muted">{unit}</span>}
      </div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function Notice({ tone = "muted", title, children, className }: { tone?: Tone; title?: string; children?: ReactNode; className?: string }) {
  return (
    <div role={tone === "red" ? "alert" : "status"} className={cx("rounded-[var(--radius-control)] px-3.5 py-3 text-sm", TONE[tone], className)}>
      {title && <div className="font-semibold">{title}</div>}
      {children && <div className={cx(title && "mt-0.5", "text-ink/80 dark:text-ink/85")}>{children}</div>}
    </div>
  );
}

/** A bar on a track whose maximum is real (score out of 5, points to the next tier). */
export function ProgressBar({ value, tone = "cobalt", label }: { value: number; tone?: "cobalt" | "teal" | "amber" | "red"; label?: string }) {
  const color = { cobalt: "bg-cobalt", teal: "bg-teal", amber: "bg-amber", red: "bg-red" }[tone];
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)} className="h-2 w-full overflow-hidden rounded-full bg-sunken">
      <div className={cx("h-full rounded-full transition-[width] duration-700 ease-out", color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: string }>; value: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-sunken p-1 [scrollbar-width:none]">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx("h-9 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors", value === t.id ? "bg-surface text-ink shadow-[var(--shadow-panel)]" : "text-muted hover:text-ink")}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Segmented filter: one choice out of a few, shown together. */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: ReadonlyArray<{ id: T; label: string }>; value: T; onChange: (t: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-sunken p-1 [scrollbar-width:none]">
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cx("h-8 shrink-0 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold transition-colors", value === o.id ? "bg-surface text-ink shadow-[var(--shadow-panel)]" : "text-muted hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="py-8">
      <div className="font-semibold">{title}</div>
      {children && <p className="mt-1 max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-[var(--radius-panel)] bg-sunken", className)} />;
}

export const fieldCls = "w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-[15px] outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-cobalt focus:ring-4 focus:ring-cobalt/15";

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0a0d12]/55 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="fx-rise max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[var(--radius-panel)] border border-line bg-surface p-6 shadow-2xl sm:rounded-[var(--radius-panel)]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-4">
          <h2 className="text-xl">{title}</h2>
          <button onClick={onClose} className="-mr-2 -mt-1 rounded-full px-3 py-1 text-sm text-muted hover:bg-sunken hover:text-ink">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
