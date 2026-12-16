"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { SMART_ENGAGEMENT, SCORING } from "@rialfi/core/client";
import type { Ranking as R, RankEntry } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useWallet } from "@/lib/wallet";
import { num, pct, shortAddr } from "@/lib/format";
import { TierProgress } from "@/components/tier";
import { Button, Card, Empty, Notice, PanelHead, Skeleton, cx } from "@/components/ui";
import { Avatar, NumberTicker, TierChip, spotlight } from "@/components/fx";

const PAGE = 50;

function who(e: RankEntry) {
  return e.displayName ?? (e.xHandle ? `@${e.xHandle}` : shortAddr(e.address));
}

function Standing() {
  const w = useWallet();
  if (!w.address)
    return (
      <Card>
        <PanelHead title="Your standing">Connect a wallet to see your rank and how far the next tier is.</PanelHead>
      </Card>
    );
  if (!w.me) return <Skeleton className="h-40" />;
  const r = w.me.ranking;
  return (
    <Card>
      <PanelHead title="Your standing" action={<Link href="/submit" className="text-sm font-semibold text-cobalt hover:underline">Submit a post</Link>}>
        Tiers follow the all-time points ranking and update after every scored post.
      </PanelHead>
      <dl className="mt-5 grid grid-cols-3 gap-4">
        <div>
          <dt className="text-xs text-muted">Rank</dt>
          <dd className="num mt-1 text-2xl">{r.rank > 0 ? `#${num(r.rank)}` : "None"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Tier</dt>
          <dd className="mt-1.5">
            <TierChip tier={w.me.tier} name={w.me.tierName} className="px-3 py-1 text-base" />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Total points</dt>
          <dd className="mt-1 text-2xl">
            <NumberTicker value={r.totalPoints} format={(n) => num(n, 1)} />
          </dd>
        </div>
      </dl>
      <div className="mt-5">
        <TierProgress ranking={r} />
      </div>
      <p className="mt-3 text-xs text-muted">
        This epoch: {num(w.me.currentEpoch.provisionalPoints, 1)} points, {num(w.me.currentEpoch.smartEngagement, 2)} smart engagement, {pct(w.me.currentEpoch.mindshareBps)} live mindshare.
      </p>
    </Card>
  );
}

function Ladder({ data }: { data: R }) {
  const tiers = [...data.tiers].filter((t) => t.id > 0).reverse();
  return (
    <Card>
      <PanelHead title="Tiers">Cut by rank among {num(data.ranked)} ranked {data.ranked === 1 ? "creator" : "creators"}. Rank #1 is always {tiers[0]?.name}.</PanelHead>
      <ol className="mt-4 divide-y divide-line">
        {tiers.map((t) => (
          <li key={t.id} className="py-3 first:pt-0 last:pb-0">
            <div className="flex items-baseline justify-between gap-3">
              <TierChip tier={t.id} name={t.name} className="text-[13px]" />
              <span className="text-[13px] text-muted">
                {t.topPct === 100 ? "Everyone ranked" : `Top ${t.topPct}%`}
                {t.cutoffRank && t.topPct !== 100 ? <span className="tabular-nums">, {t.cutoffRank === 1 ? "rank 1" : `ranks 1–${num(t.cutoffRank)}`}</span> : null}
              </span>
            </div>
            <p className="mt-0.5 text-[13px] text-muted">{t.perks}</p>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function HowMindshare() {
  return (
    <Card>
      <PanelHead title="How mindshare is split" />
      <ul className="mt-3 space-y-2 text-[13px] text-muted">
        <li>
          {Math.round((1 - SMART_ENGAGEMENT.mindshareWeight) * 100)}% comes from your scored points this epoch, raised to the power {SCORING.alpha} before the shares are taken.
        </li>
        <li>
          {Math.round(SMART_ENGAGEMENT.mindshareWeight * 100)}% comes from smart engagement: replies and quotes on X from other ranked creators, weighted by their tier ({SMART_ENGAGEMENT.tierWeight.slice(1).join(", ")} from Spark to Apex).
        </li>
        <li>Likes, reposts and engagement from unranked accounts are not counted.</li>
      </ul>
    </Card>
  );
}

/** The top three, second and third either side of first (mobbin leaderboards). */
function Podium({ entries, me }: { entries: RankEntry[]; me: string | null }) {
  const order = entries.length === 3 ? [entries[1]!, entries[0]!, entries[2]!] : entries;
  const lift: Record<number, string> = { 1: "sm:-translate-y-4", 2: "", 3: "sm:translate-y-2" };
  return (
    <ol aria-label="Top three" className={cx("grid gap-4", entries.length === 1 ? "sm:max-w-sm" : entries.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
      {order.map((e, i) => {
        const first = e.rank === 1;
        const mine = !!me && e.address.toLowerCase() === me.toLowerCase();
        return (
          <li
            key={e.address}
            onPointerMove={spotlight}
            className={cx(
              "fx-rise fx-spot relative flex flex-col items-center rounded-[var(--radius-panel)] border bg-surface px-5 pb-6 pt-7 text-center shadow-[var(--shadow-panel)]",
              first ? "fx-beam border-cobalt/30" : "border-line",
              entries.length === 3 && lift[e.rank],
              entries.length === 3 && !first && "max-sm:order-last",
            )}
            style={{ "--d": `${i * 70}ms` } as CSSProperties}
          >
            <span className={cx("num absolute left-4 top-4 grid size-7 place-items-center rounded-full text-xs font-semibold", first ? "bg-cobalt text-cobalt-ink" : "bg-sunken text-muted")}>{e.rank}</span>
            <Avatar seed={e.address} label={who(e)} size={first ? 72 : 60} />
            <div className="mt-3 max-w-full truncate font-display text-lg font-bold">{who(e)}</div>
            <div className="mt-1 flex items-center gap-1.5">
              <TierChip tier={e.tier} name={e.tierName} />
              {mine && <span className="text-xs text-muted">you</span>}
            </div>
            <div className="mt-4 text-3xl tracking-tight">
              <NumberTicker value={e.totalPoints} format={(n) => num(n, 1)} />
            </div>
            <div className="text-xs text-muted">points, {pct(e.mindshareBps)} mindshare</div>
          </li>
        );
      })}
    </ol>
  );
}

export default function Ranking() {
  const w = useWallet();
  const [pages, setPages] = useState(1);
  const { data, error, loading } = useApi<R>(`/v1/ranking?limit=${PAGE * pages}`);
  return (
    <div className="space-y-8">
      <header className="fx-rise max-w-2xl">
        <h1 className="text-4xl sm:text-5xl">Ranking</h1>
        <p className="mt-3 text-lg leading-relaxed text-muted">Every creator with a scored X post, ordered by all-time points. Your place here sets your tier, and your tier sets the campaigns and access you can reach.</p>
      </header>
      {error && <Notice tone="red">{error}</Notice>}
      {data && data.entries.length > 0 && <Podium entries={data.entries.slice(0, 3)} me={w.address} />}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <Card className="p-0 sm:p-0">
            {loading && !data ? (
              <Skeleton className="m-6 h-64" />
            ) : !data?.entries.length ? (
              <div className="px-6">
                <Empty title="Nobody is ranked yet">The first scored post on X opens the ranking.</Empty>
              </div>
            ) : (
              <table className="w-full text-sm">
                <caption className="sr-only">Creators by all-time points, epoch {data.epochId}</caption>
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th scope="col" className="py-3 pl-5 pr-2 font-medium">#</th>
                    <th scope="col" className="px-2 py-3 font-medium">Creator</th>
                    <th scope="col" className="px-2 py-3 font-medium">Tier</th>
                    <th scope="col" className="px-2 py-3 text-right font-medium">Points</th>
                    <th scope="col" className="hidden px-2 py-3 text-right font-medium sm:table-cell">Mindshare</th>
                    <th scope="col" className="hidden py-3 pl-2 pr-5 text-right font-medium md:table-cell">Smart eng.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.entries.map((e) => {
                    const mine = !!w.address && e.address.toLowerCase() === w.address.toLowerCase();
                    return (
                      <tr key={e.address} className={cx("transition-colors hover:bg-sunken/50", mine && "bg-cobalt-soft/50")} aria-current={mine ? "true" : undefined}>
                        <td className="num py-3 pl-5 pr-2 text-muted">{e.rank}</td>
                        <td className="w-full max-w-0 px-2 py-2.5">
                          <div className="flex items-center gap-3">
                            <Avatar seed={e.address} label={who(e)} size={32} />
                            <div className="min-w-0">
                              <div className="truncate font-semibold">
                                {who(e)}
                                {mine && <span className="ml-1.5 text-xs font-normal text-muted">you</span>}
                              </div>
                              {e.xHandle && e.displayName && <div className="truncate text-xs text-muted">@{e.xHandle}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="px-2 py-2.5">
                          <TierChip tier={e.tier} name={e.tierName} />
                        </td>
                        <td className="num px-2 py-2.5 text-right">{num(e.totalPoints, 1)}</td>
                        <td className="num hidden px-2 py-2.5 text-right sm:table-cell">{pct(e.mindshareBps)}</td>
                        <td className="num hidden py-2.5 pl-2 pr-5 text-right md:table-cell">{num(e.smartEngagement, 2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
          {data && data.entries.length < data.ranked && (
            <Button variant="secondary" size="sm" className="mt-4" onClick={() => setPages((p) => p + 1)} loading={loading}>
              Show more
            </Button>
          )}
        </div>
        <div className="min-w-0 space-y-6">
          <Standing />
          {data && <Ladder data={data} />}
          <HowMindshare />
        </div>
      </div>
    </div>
  );
}
