"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { TIERS } from "@rialfi/core/client";
import type { CampaignCard as C } from "@/lib/api";
import { DIFFICULTY, dateShort, num } from "@/lib/format";
import { Arrow, Badge, Skeleton, cx } from "./ui";
import { NumberTicker, TierChip, Trace } from "./fx";
import { CampaignCover } from "./campaign-cover";

const tierName = (t: number) => TIERS[t]?.name ?? `Tier ${t}`;

/** Whole days until a campaign closes, from its real end date. */
export function daysLeft(iso: string) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
}

const COLS = "md:grid-cols-[9.5rem_minmax(0,1fr)_5.5rem_5.5rem_6.5rem_1.5rem]";

/**
 * Campaigns are compared on the same figures, so they sit on one board: what the partner wants on the left,
 * then valid posts, creators and days left, read from the API.
 */
export function CampaignGrid({ items, loading, compact = false }: { items: C[] | null | undefined; loading?: boolean; compact?: boolean }) {
  if (loading || !items)
    return (
      <div className="space-y-px overflow-hidden rounded-[var(--radius-panel)] border border-line">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24 rounded-none" />
        ))}
      </div>
    );
  return (
    <div data-fx="frame" className="relative overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface">
      <div data-fx="cols" className={cx("hidden gap-6 border-b border-line px-5 py-2.5 md:grid", COLS)}>
        <span className="label col-span-2">Campaign</span>
        <span className="label text-right">Valid posts</span>
        <span className="label text-right">Creators</span>
        <span className="label text-right">Closes in</span>
        <span />
      </div>
      <ul data-fx="rows" className="divide-y divide-line">
        {items.map((c) => (
          <CampaignRow key={c.slug} c={c} compact={compact} />
        ))}
      </ul>
      <Trace />
    </div>
  );
}

function CampaignRow({ c, compact }: { c: C; compact: boolean }) {
  const diff = DIFFICULTY[c.difficulty] ?? DIFFICULTY.beginner!;
  const days = daysLeft(c.endsAt);
  return (
    <li className="fx-edge">
      <Link href={`/campaigns/${c.slug}`} className={cx("group grid gap-x-6 gap-y-3 px-5 py-5 transition-colors duration-[120ms] hover:bg-sunken/60 md:items-center", COLS)}>
        <CampaignCover slug={c.slug} title={c.title} className="transition-colors duration-[120ms] group-hover:border-line-strong" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={diff.tone}>{diff.label}</Badge>
            {c.minTier > 0 && <TierChip tier={c.minTier} name={`${tierName(c.minTier)} and up`} />}
            <span className="text-xs text-muted">Counts toward {c.benefitLabel}</span>
          </div>
          <h3 className="mt-2 text-[17px] leading-snug tracking-[-0.02em]">{c.title}</h3>
          {!compact && <p className="mt-1 line-clamp-2 max-w-2xl text-sm leading-relaxed text-muted">{c.teaser}</p>}
        </div>
        <dl className="grid grid-cols-3 gap-4 md:contents">
          <Fig label="Valid posts" value={<NumberTicker value={c.validSubmissions} format={(n) => num(n)} />} />
          <Fig label="Creators" value={<NumberTicker value={c.participants} format={(n) => num(n)} />} />
          <Fig label="Closes in" value={days === 0 ? "Today" : <NumberTicker value={days} format={(n) => `${n}d`} />} hint={dateShort(c.endsAt)} />
        </dl>
        <span className="hidden justify-self-end text-muted transition-colors group-hover:text-ink md:block">
          <Arrow />
        </span>
      </Link>
    </li>
  );
}

function Fig({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="md:text-right">
      <dt className="label md:sr-only">{label}</dt>
      <dd className="num mt-1 text-xl font-semibold tracking-[-0.03em] md:mt-0">{value}</dd>
      {hint && <dd className="text-xs text-faint">{hint}</dd>}
    </div>
  );
}
