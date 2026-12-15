import Link from "next/link";
import { TIERS } from "@rialfi/core/client";
import type { CampaignCard as C } from "@/lib/api";
import { DIFFICULTY, dateShort } from "@/lib/format";
import { Badge, Skeleton } from "./ui";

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
