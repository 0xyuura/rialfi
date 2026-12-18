"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

/** The outline a panel draws around itself the first time it comes into view (DESIGN.md, revision 7). */
export function Trace() {
  return (
    <svg aria-hidden className="fx-trace" preserveAspectRatio="none">
      <rect x="0" y="0" width="100%" height="100%" rx="10" ry="10" pathLength={100} />
    </svg>
  );
}

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");
export { cx };

type Variant = "primary" | "secondary" | "ghost" | "teal" | "danger";
const VARIANT: Record<Variant, string> = {
  primary: "bg-action text-action-ink hover:opacity-85 active:opacity-100",
  teal: "bg-teal text-white hover:opacity-90 dark:text-canvas",
  secondary: "bg-surface text-ink ring-1 ring-inset ring-line-strong hover:ring-ink/40",
  ghost: "text-ink hover:bg-sunken",
  danger: "text-red ring-1 ring-inset ring-red/30 hover:bg-red-soft",
};
const SIZE = { sm: "h-8 px-3 text-[13px]", md: "h-10 px-4 text-sm", lg: "h-12 px-5 text-[15px]" } as const;
const base = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-control)] font-medium transition-[opacity,background-color,box-shadow,color,transform] duration-[120ms] ease-[var(--ease-out)] active:scale-[0.97]";

/** The arrow on a button that leads somewhere; it moves on hover. */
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
    <Link href={href} className={cx("inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-sm font-medium text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink", className)}>
      {children} <Arrow />
    </Link>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx("inline-block size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

export function Card({ children, className, as: As = "section" }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" }) {
  return (
    <As data-fx="frame" className={cx("relative rounded-[var(--radius-panel)] border border-line bg-surface p-5 sm:p-6", className)}>
      {children}
      <Trace />
    </As>
  );
}

/** Panel heading: a title, an optional one-line explanation, and an optional action on the right. */
export function PanelHead({ title, children, action, id }: { title: string; children?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 id={id} className="scroll-mt-24 text-[17px]">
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
  return <span className={cx("inline-flex items-center whitespace-nowrap rounded-[4px] px-1.5 py-0.5 text-xs font-medium", TONE[tone], className)}>{children}</span>;
}

/** One of at most 3 headline numbers per screen (blueprint §1). */
/** A figure renders in mono; a word (a tier name) does not. `unit` sits after the figure in body type. */
export function Metric({ label, value, unit, hint, text }: { label: string; value: ReactNode; unit?: string; hint?: ReactNode; text?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="label">{label}</div>
      <div className="mt-1.5 truncate">
        <span className={cx("text-[28px] font-semibold tracking-[-0.04em] sm:text-[34px]", !text && "num")}>{value}</span>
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
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)} className="h-1.5 w-full overflow-hidden rounded-[2px] bg-sunken">
      <div data-fx="bar" className={cx("h-full rounded-[2px]", color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: string }>; value: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" className="flex max-w-full gap-5 overflow-x-auto border-b border-line [scrollbar-width:none]">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx("-mb-px h-10 shrink-0 border-b-2 text-sm font-medium transition-colors", value === t.id ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink")}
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
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto [scrollbar-width:none]">
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cx("h-8 shrink-0 whitespace-nowrap rounded-[var(--radius-control)] px-3 text-[13px] font-medium ring-1 ring-inset transition-colors duration-[120ms]", value === o.id ? "bg-action text-action-ink ring-action" : "text-muted ring-line hover:text-ink hover:ring-line-strong")}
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
  return <div className={cx("animate-pulse rounded-[var(--radius-control)] bg-sunken", className)} />;
}

export const fieldCls = "w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-[15px] outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-ink focus:ring-2 focus:ring-ink/10";

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const items = () => Array.from(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => el.offsetParent !== null);
    // Focus the first field if there is one, otherwise the dialog itself.
    const first = items().find((el) => el.matches("input,select,textarea")) ?? box.current;
    first?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const list = items();
      if (list.length === 0) {
        e.preventDefault();
        return;
      }
      const head = list[0]!;
      const tail = list[list.length - 1]!;
      const at = document.activeElement;
      if (e.shiftKey && (at === head || !box.current.contains(at))) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && (at === tail || !box.current.contains(at))) {
        e.preventDefault();
        head.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (before && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#05070a]/60 sm:items-center sm:p-4">
      <button aria-hidden tabIndex={-1} className="absolute inset-0 cursor-default" onClick={onClose} />
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="fx-rise relative outline-none max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[var(--radius-panel)] border border-line bg-surface p-6 shadow-[0_24px_64px_-24px_rgb(0_0_0/0.5)] sm:rounded-[var(--radius-panel)]">
        <div className="mb-3 flex items-start justify-between gap-4">
          <h2 className="text-xl">{title}</h2>
          <button onClick={onClose} className="-mr-2 -mt-1.5 min-h-10 rounded-[var(--radius-control)] px-3 py-1 text-sm text-muted hover:bg-sunken hover:text-ink">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
