"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { RLO_BALANCE, TIERS } from "@rialfi/core/client";
import type { CampaignCard as C } from "@/lib/api";
import { DIFFICULTY, dateShort, num } from "@/lib/format";
import { Arrow, Badge, Skeleton, cx } from "./ui";
import { TierChip } from "./fx";
import { CampaignBanner } from "./campaign-banner";
import { RialoMark } from "./rialo-mark";

const tierName = (t: number) => TIERS[t]?.name ?? `Tier ${t}`;
const ENTRY = Number(RLO_BALANCE.submitFee / 10n ** 18n);

/** Whole days until a campaign closes, from its real end date. */
export function daysLeft(iso: string) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
}

/** Time left to the end date, ticking each second once the page is in the browser. */
function useCountdown(iso: string) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (now === null) return null;
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return { ended: true, soon: false, text: "Closed" };
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(Math.floor((s % 86400) / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  return { ended: false, soon: ms < 86_400_000, text: d > 0 ? `${d}d ${clock}` : clock };
}

/** What a campaign leads to, drawn as a small glyph beside its benefit. */
const REWARD_ICON: Record<string, string> = {
  reputation_only: "M12 3.5 14.6 9l6 .6-4.5 4 1.3 5.9L12 16.6l-5.4 2.9 1.3-5.9-4.5-4 6-.6z",
  access_allowlist: "M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3M12 14.5v2.5",
  ecosystem_grant: "M12 3v18M7.5 7.5h6.25a2.75 2.75 0 0 1 0 5.5h-3.5a2.75 2.75 0 0 0 0 5.5H16.5",
};

/**
 * Campaigns as banner cards (Rally's campaign grid, in Rialo's colours): the banner, who runs it, what it
 * leads to, the chips a creator filters by in their head, then the time left and the way in.
 */
export function CampaignGrid({ items, loading }: { items: C[] | null | undefined; loading?: boolean; compact?: boolean }) {
  if (loading || !items)
    return (
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[23rem] rounded-[var(--radius-panel)]" />
        ))}
      </div>
    );
  return (
    <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((c) => (
        <li key={c.slug} data-fx="card">
          <CampaignItem c={c} />
        </li>
      ))}
    </ul>
  );
}

function CampaignItem({ c }: { c: C }) {
  const diff = DIFFICULTY[c.difficulty] ?? DIFFICULTY.beginner!;
  const left = useCountdown(c.endsAt);
  const ended = left?.ended ?? false;
  return (
    <Link
      href={`/campaigns/${c.slug}`}
      className="group flex h-full flex-col overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface transition-[transform,border-color,box-shadow] duration-[180ms] ease-[var(--ease-out-quint)] hover:-translate-y-[3px] hover:border-teal/45 hover:shadow-[var(--shadow-lift)] focus-visible:-translate-y-[3px]"
    >
      <div data-fx="parallax" className="relative aspect-[25/6] overflow-hidden border-b border-line bg-[#010101]">
        <div className="fx-depth size-full">
          <CampaignBanner slug={c.topic ?? c.slug} title={c.title} className={cx("size-full transition-[transform,filter,opacity] duration-[250ms] ease-[var(--ease-out-quint)] group-hover:scale-[1.03]", ended && "opacity-90 grayscale")} />
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center gap-3">
          <RialoMark className="size-9" />
          <div className="min-w-0">
            <h3 className="line-clamp-1 text-[15.5px] font-[700] leading-tight tracking-[-0.015em]" title={c.title}>
              {c.title}
            </h3>
            <p className="truncate text-[13px] text-muted">Rialo ecosystem campaign</p>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-teal-soft text-teal" aria-hidden>
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
              <path d={REWARD_ICON[c.rewardMode] ?? REWARD_ICON.reputation_only} />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[18px] font-[780] leading-tight tracking-[-0.02em] [font-stretch:106%]">{c.benefitLabel}</div>
            <div className="num truncate text-[12.5px] text-muted" title="Fees and rewards settle on Base Sepolia, a test network">
              Entry {num(ENTRY)} $RLO on Base Sepolia
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          <Badge tone={diff.tone}>{diff.label}</Badge>
          {c.minTier > 0 ? <TierChip tier={c.minTier} name={`${tierName(c.minTier)} and up`} /> : <Badge>Every tier</Badge>}
          {c.taskCount > 0 && <Badge>{c.taskCount} tasks</Badge>}
        </div>
        <p className="num mt-3 text-[12.5px] text-muted">
          {num(c.validSubmissions)} valid {c.validSubmissions === 1 ? "post" : "posts"} from {num(c.participants)} {c.participants === 1 ? "creator" : "creators"}
        </p>

        <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-4 [margin-top:max(1rem,auto)]">
          <div className="min-w-0">
            <div className="text-[11.5px] text-faint">{ended ? "Ended" : "Closes in"}</div>
            <div className={cx("clock truncate text-sm font-[650]", left?.soon ? "text-amber" : "text-ink")} title={dateShort(c.endsAt)}>
              {left ? left.text : `${daysLeft(c.endsAt)}d`}
            </div>
          </div>
          {ended ? (
            <span className="inline-flex h-10 items-center rounded-full bg-sunken px-5 text-sm font-[600] text-muted">Completed</span>
          ) : (
            <span className="inline-flex h-10 items-center gap-2 rounded-full bg-teal px-5 text-sm font-[620] text-teal-ink transition-[box-shadow,filter] duration-[180ms] group-hover:brightness-[1.06]">
              Join
              <Arrow />
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
