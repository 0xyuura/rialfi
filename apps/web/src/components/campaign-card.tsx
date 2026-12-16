"use client";

import type { CSSProperties } from "react";
import Link from "next/link";
import { TIERS } from "@rialfi/core/client";
import type { CampaignCard as C } from "@/lib/api";
import { DIFFICULTY, dateShort } from "@/lib/format";
import { Arrow, Badge, Skeleton } from "./ui";
import { spotlight, TierChip } from "./fx";

const tierName = (t: number) => TIERS[t]?.name ?? `Tier ${t}`;

/** Campaigns are compared on the same few fields, so they are rows in one list, not cards. */
export function CampaignList({ items, loading }: { items: C[] | null | undefined; loading?: boolean }) {
  if (loading || !items) return <Skeleton className="h-64" />;
  return (
    <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface">
      <div className="hidden grid-cols-[minmax(0,1fr)_7.5rem_11rem_5.5rem] gap-6 border-b border-line bg-sunken/60 px-5 py-2 text-xs text-muted md:grid">
        <span>Campaign</span>
        <span>Level</span>
        <span>Counts toward</span>
        <span className="text-right">Ends</span>
      </div>
      <ul className="divide-y divide-line">
        {items.map((c) => (
          <CampaignRow key={c.slug} c={c} />
        ))}
      </ul>
    </div>
  );
}

function CampaignRow({ c }: { c: C }) {
  const diff = DIFFICULTY[c.difficulty] ?? DIFFICULTY.beginner!;
  return (
    <li>
      <Link href={`/campaigns/${c.slug}`} className="group grid gap-x-6 gap-y-2 px-5 py-4 transition-colors hover:bg-sunken/50 md:grid-cols-[minmax(0,1fr)_7.5rem_11rem_5.5rem] md:items-center">
        <div className="min-w-0">
          <div className="font-semibold group-hover:text-cobalt">{c.title}</div>
          <p className="mt-0.5 line-clamp-1 text-sm text-muted">{c.teaser}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm md:contents">
          <span className="md:block">
            <Badge tone={diff.tone}>{diff.label}</Badge>
            {c.minTier > 0 && <span className="ml-1.5 text-xs text-muted md:mt-1 md:ml-0 md:block">{tierName(c.minTier)} and up</span>}
          </span>
          <span className="text-muted md:text-ink">{c.benefitLabel}</span>
          <span className="text-muted md:text-right">
            <span className="md:hidden">Ends </span>
            {dateShort(c.endsAt)}
          </span>
        </div>
      </Link>
    </li>
  );
}

/** Campaigns as cards you open, with a light that follows the pointer (magicui Magic Card). */
export function CampaignGrid({ items, loading }: { items: C[] | null | undefined; loading?: boolean }) {
  if (loading || !items)
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-56" />
        ))}
      </div>
    );
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((c, i) => (
        <li key={c.slug} className="fx-rise" style={{ "--d": `${Math.min(i, 8) * 50}ms` } as CSSProperties}>
          <CampaignTile c={c} />
        </li>
      ))}
    </ul>
  );
}

function CampaignTile({ c }: { c: C }) {
  const diff = DIFFICULTY[c.difficulty] ?? DIFFICULTY.beginner!;
  return (
    <Link
      href={`/campaigns/${c.slug}`}
      onPointerMove={spotlight}
      className="fx-spot group flex h-full flex-col rounded-[var(--radius-panel)] border border-line bg-surface p-5 shadow-[var(--shadow-panel)] transition-transform hover:-translate-y-0.5"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={diff.tone}>{diff.label}</Badge>
        {c.minTier > 0 && <TierChip tier={c.minTier} name={`${tierName(c.minTier)} and up`} />}
      </div>
      <h3 className="mt-4 text-lg leading-snug group-hover:text-cobalt">{c.title}</h3>
      <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted">{c.teaser}</p>
      <div className="flex-1" />
      <dl className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-t border-line pt-4 text-[13px]">
        <dt className="text-muted">Counts toward</dt>
        <dt className="text-right text-muted">Ends</dt>
        <dd className="truncate font-semibold">{c.benefitLabel}</dd>
        <dd className="text-right font-semibold">{dateShort(c.endsAt)}</dd>
      </dl>
      <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-cobalt">
        See how it is scored <Arrow />
      </span>
    </Link>
  );
}
