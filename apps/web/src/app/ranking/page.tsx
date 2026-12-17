"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SMART_ENGAGEMENT, SCORING } from "@rialfi/core/client";
import { mediaSrc, profileHref, type Circles as C, type Ranking as R, type RankEntry } from "@/lib/api";
import type { EpochNow } from "@/components/opening/opening";
import { useApi } from "@/lib/use-api";
import { useWallet } from "@/lib/wallet";
import { dateShort, num, pct, shortAddr } from "@/lib/format";
import { TierProgress } from "@/components/tier";
import { Button, Card, Empty, Notice, PanelHead, Skeleton, Tabs, cx } from "@/components/ui";
import { Avatar, NumberTicker, TierChip } from "@/components/fx";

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
      <PanelHead title="Your standing" action={<Link href="/submit" className="text-sm font-medium underline decoration-line-strong underline-offset-4 hover:decoration-ink">Submit a post</Link>}>
        Tiers follow the all-time points ranking and update after every scored post.
      </PanelHead>
      <dl className="mt-5 grid grid-cols-3 gap-4">
        <div>
          <dt className="label">Rank</dt>
          <dd className="num mt-1.5 text-3xl font-semibold tracking-[-0.04em]">{r.rank > 0 ? `#${num(r.rank)}` : "None"}</dd>
        </div>
        <div>
          <dt className="label">Tier</dt>
          <dd className="mt-2.5">
            <TierChip tier={w.me.tier} name={w.me.tierName} className="text-sm" />
          </dd>
        </div>
        <div>
          <dt className="label">Total points</dt>
          <dd className="mt-1.5 text-3xl font-semibold tracking-[-0.04em]">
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
          {Math.round(SMART_ENGAGEMENT.mindshareWeight * 100)}% comes from smart engagement: replies and quotes on X from other ranked creators, weighted by their tier ({SMART_ENGAGEMENT.tierWeight.slice(1).join(", ")} from Stone to Legend).
        </li>
        <li>Likes, reposts and engagement from unranked accounts are not counted.</li>
      </ul>
    </Card>
  );
}

/** The top three as the first row of the board. Empty places stay on the board, marked open. */
function Podium({ entries, me }: { entries: RankEntry[]; me: string | null }) {
  const slots = [0, 1, 2].map((i) => entries[i] ?? null);
  return (
    <ol aria-label="Top three" className="grid overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface sm:grid-cols-3">
      {slots.map((e, i) => {
        const mine = !!e && !!me && e.address.toLowerCase() === me.toLowerCase();
        return (
          <li key={e?.address ?? `open-${i}`} className={cx("relative flex min-h-44 flex-col px-5 pb-5 pt-4", i > 0 && "border-t border-line sm:border-l sm:border-t-0", i === 0 && "before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-ink")}>
            <div className="flex items-start justify-between">
              <span className={cx("num text-[56px] font-semibold leading-none tracking-[-0.06em]", e ? "text-ink" : "text-line-strong")}>{i + 1}</span>
              {e && <TierChip tier={e.tier} name={e.tierName} />}
            </div>
            {e ? (
              <>
                <div className="mt-auto flex items-center gap-2.5 pt-6">
                  <Avatar seed={e.address} label={who(e)} src={mediaSrc(e.avatarUrl)} size={30} />
                  <span className="min-w-0 truncate font-medium">
                    <Link href={profileHref(e)} className="hover:underline">{who(e)}</Link>
                    {mine && <span className="ml-1.5 text-xs font-normal text-muted">you</span>}
                  </span>
                </div>
                <div className="mt-3 flex items-baseline justify-between gap-3">
                  <span className="text-2xl font-semibold tracking-[-0.04em]">
                    <NumberTicker value={e.totalPoints} format={(n) => num(n, 1)} />
                    <span className="ml-1 text-sm font-normal text-muted">pts</span>
                  </span>
                  <span className="num text-sm text-muted">{pct(e.mindshareBps)}</span>
                </div>
              </>
            ) : (
              <p className="mt-auto pt-6 text-sm text-muted">Open. The next creator with a scored post takes this place.</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export default function Ranking() {
  const w = useWallet();
  const [pages, setPages] = useState(1);
  const [view, setView] = useState<"creators" | "circles">("creators");
  const { data, error, loading } = useApi<R>(`/v1/ranking?limit=${PAGE * pages}`);
  return (
    <div className="space-y-8">
      <header className="fx-rise grid gap-8 border-b border-line pb-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="max-w-2xl">
          <h1 className="text-4xl sm:text-[52px] sm:leading-[1.02]">Ranking</h1>
          <p className="mt-4 leading-relaxed text-muted">Every creator with a scored X post, ordered by all-time points. Your place sets your tier, and your tier sets the campaigns and access you can reach.</p>
        </div>
        <dl className="grid grid-cols-3 gap-8">
          {(
            [
              ["Ranked", data ? num(data.ranked) : null],
              ["Epoch", data ? String(data.epochId) : null],
              ["Rank 1 points", data?.entries[0] ? num(data.entries[0].totalPoints, 1) : data ? "0" : null],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt className="label">{k}</dt>
              <dd className="num mt-1.5 text-4xl font-semibold tracking-[-0.04em]">{v ?? <span className="text-faint">0</span>}</dd>
            </div>
          ))}
        </dl>
      </header>
      <EpochClock />
      {error && <Notice tone="red">{error}</Notice>}
      {data && data.entries.length > 0 && <Podium entries={data.entries.slice(0, 3)} me={w.address} />}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="mb-4">
            <Tabs
              tabs={[
                { id: "creators", label: "Creators" },
                { id: "circles", label: "Circles" },
              ]}
              value={view}
              onChange={setView}
            />
          </div>
          {view === "circles" ? (
            <CircleBoard />
          ) : (
          <>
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
                  <tr className="border-b border-line text-left">
                    <th scope="col" className="label py-3 pl-5 pr-2 font-medium">#</th>
                    <th scope="col" className="label px-2 py-3 font-medium">Creator</th>
                    <th scope="col" className="label px-2 py-3 font-medium">Tier</th>
                    <th scope="col" className="label px-2 py-3 text-right font-medium">Points</th>
                    <th scope="col" className="label hidden px-2 py-3 text-right font-medium sm:table-cell">Mindshare</th>
                    <th scope="col" className="label hidden whitespace-nowrap py-3 pl-2 pr-5 text-right font-medium md:table-cell">Smart eng.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.entries.map((e) => {
                    const mine = !!w.address && e.address.toLowerCase() === w.address.toLowerCase();
                    return (
                      <tr key={e.address} className={cx("transition-colors hover:bg-sunken/50", mine && "bg-teal-soft/50")} aria-current={mine ? "true" : undefined}>
                        <td className="num py-3 pl-5 pr-2 text-muted">{e.rank}</td>
                        <td className="w-full max-w-0 px-2 py-2.5">
                          <div className="flex items-center gap-3">
                            <Avatar seed={e.address} label={who(e)} src={mediaSrc(e.avatarUrl)} size={28} />
                            <div className="min-w-0">
                              <div className="truncate font-medium">
                                <Link href={profileHref(e)} className="hover:underline">{who(e)}</Link>
                                {mine && <span className="ml-1.5 text-xs font-normal text-muted">you</span>}
                              </div>
                              {e.xHandle && e.displayName && <div className="truncate text-xs text-muted">@{e.xHandle}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="px-2 py-2.5">
                          <TierChip tier={e.tier} name={e.tierName} />
                        </td>
                        <td className="num px-2 py-2.5 text-right font-semibold">{num(e.totalPoints, 1)}</td>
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
          </>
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

/** The open epoch's real closing time, counted down each second. The ranking itself is live: it moves after every scored post. */
function EpochClock() {
  const epoch = useApi<EpochNow>("/v1/epochs/current").data;
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (!epoch || now === null) return <Skeleton className="h-12" />;
  const ms = Math.max(0, new Date(epoch.endsAt).getTime() - now);
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-[var(--radius-panel)] border border-line bg-surface px-5 py-3 text-sm">
      <p className="text-muted">
        <span className="font-medium text-ink">Live.</span> The ranking moves after every scored post. Tiers and mindshare settle when epoch {epoch.epochId} closes on{" "}
        {dateShort(epoch.endsAt)}.
      </p>
      <p className="flex items-baseline gap-2" aria-label={ms > 0 ? `Epoch ${epoch.epochId} closes in ${d} days, ${h} hours and ${m} minutes` : `Epoch ${epoch.epochId} is closing`}>
        <span className="label" aria-hidden>
          Closes in
        </span>
        <span className="num font-semibold" aria-hidden>
          {ms > 0 ? `${d}d ${two(h)}:${two(m)}:${two(sec)}` : "closing now"}
        </span>
      </p>
    </div>
  );
}

/** Circles: creators joined by smart engagement, a reply or quote on another creator's scored post. */
function CircleBoard() {
  const w = useWallet();
  const { data, error, loading } = useApi<C>("/v1/circles");
  if (error) return <Notice tone="red">{error}</Notice>;
  if (loading && !data) return <Skeleton className="h-64" />;
  const list = data?.circles ?? [];
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-muted">
        A circle forms when ranked creators reply to or quote each other&apos;s scored posts on X. Every link below is one of those interactions, recorded by RialFi. Circles are ordered by
        their members&apos; combined points.
      </p>
      {list.length === 0 ? (
        <Card>
          <Empty title="No circles yet">
            The first one forms when a ranked creator replies to or quotes another creator&apos;s scored post, and logs it under Smart engagement in their Passport.
          </Empty>
        </Card>
      ) : (
        <ol className="space-y-3">
          {list.map((c) => {
            const mine = !!data?.mine && data.mine.rank === c.rank;
            const lead = c.lead.xHandle ? `@${c.lead.xHandle}` : c.lead.displayName ?? shortAddr(c.lead.address);
            return (
              <li key={c.rank} className={cx("rounded-[var(--radius-panel)] border bg-surface p-5", mine ? "border-ink" : "border-line")} aria-current={mine ? "true" : undefined}>
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div className="flex items-baseline gap-3">
                    <span className="num text-2xl font-semibold tracking-[-0.04em] text-muted">{c.rank}</span>
                    <h3 className="text-base">
                      {lead}&apos;s circle
                      {mine && <span className="ml-2 text-xs font-normal text-muted">yours</span>}
                    </h3>
                  </div>
                  <span className="num text-lg font-semibold">{num(c.totalPoints, 1)}</span>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-4 text-sm sm:max-w-md">
                  {(
                    [
                      ["Members", c.size],
                      ["Links", c.links],
                      ["Interactions", c.interactions],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k}>
                      <dt className="label">{k}</dt>
                      <dd className="num mt-0.5 font-semibold">{num(v)}</dd>
                    </div>
                  ))}
                </dl>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {c.members.map((m) => {
                    const you = !!w.address && m.address.toLowerCase() === w.address.toLowerCase();
                    const name = m.xHandle ? `@${m.xHandle}` : m.displayName ?? shortAddr(m.address);
                    return (
                      <li key={m.address} className="flex items-center gap-2 rounded-[var(--radius-control)] border border-line py-1 pl-1 pr-2.5 text-[13px]">
                        <Avatar seed={m.address} label={name} src={mediaSrc(m.avatarUrl)} size={22} />
                        <Link href={profileHref(m)} className="font-medium hover:underline">{name}</Link>
                        {you && <span className="text-muted">you</span>}
                        <span className="num text-muted">{num(m.totalPoints, 1)}</span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
