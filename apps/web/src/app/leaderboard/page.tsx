"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { SMART_ENGAGEMENT, SCORING } from "@rialfi/core/client";
import { api, mediaSrc, profileHref, type Circles as C, type Ranking as R, type RankEntry, type SnapshotStatus } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useWallet } from "@/lib/wallet";
import { num, pct, shortAddr } from "@/lib/format";
import { TierProgress } from "@/components/tier";
import { Button, Card, Empty, Notice, PanelHead, Skeleton, Tabs, TextLink, cx, fieldCls } from "@/components/ui";
import { Avatar, NumberTicker, TierChip, Trace, tierTone } from "@/components/fx";
import { Move, SyncRail, countdown, localTime, useNow, utcTime } from "@/components/sync";

const PAGE = 50;

function who(e: { displayName: string | null; xHandle: string | null; address: string }) {
  return e.displayName ?? (e.xHandle ? `@${e.xHandle}` : shortAddr(e.address));
}
const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** First page from the hook, further pages appended with offset (the API serves at most 100 a call). */
function useBoard(version: number) {
  const first = useApi<R>(`/v1/ranking?limit=${PAGE}&v=${version}`);
  const [more, setMore] = useState<RankEntry[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => setMore([]), [first.data]);
  const entries = useMemo(() => [...(first.data?.entries ?? []), ...more], [first.data, more]);
  const loadMore = useCallback(
    async (until?: number) => {
      if (!first.data) return;
      setLoadingMore(true);
      try {
        let have = entries.length;
        const target = Math.min(first.data.ranked, until ?? have + PAGE);
        const got: RankEntry[] = [];
        while (have < target) {
          const r = await api<R>(`/v1/ranking?limit=100&offset=${have}`);
          if (!r.entries.length) break;
          got.push(...r.entries);
          have += r.entries.length;
        }
        setMore((m) => [...m, ...got]);
      } finally {
        setLoadingMore(false);
      }
    },
    [first.data, entries.length],
  );
  return { ...first, entries, loadMore, loadingMore };
}

const circlesEnabled = false;

export default function Leaderboard() {
  const w = useWallet();
  const now = useNow();
  const [version, setVersion] = useState(0);
  const board = useBoard(version);
  const data = board.data;
  const snap = useApi<SnapshotStatus>("/v1/snapshots/status").data;
  const [view, setView] = useState<"creators" | "circles">("creators");

  // When the next sync time passes, take it: fetch the board again (the server syncs on that first request).
  const nextAt = data ? new Date(data.sync.nextSyncAt).getTime() : null;
  const due = now !== null && nextAt !== null && now >= nextAt;
  const refreshMe = w.refreshMe;
  useEffect(() => {
    if (!due) return;
    const t = window.setTimeout(() => {
      setVersion((v) => v + 1);
      void refreshMe?.();
    }, 1500);
    return () => window.clearTimeout(t);
  }, [due, refreshMe]);

  const leader = board.entries[0] ?? null;
  return (
    <div className="space-y-8">
      <header className="grid gap-8 border-b border-line pb-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="max-w-2xl">
          <h1 data-fx="title" className="text-4xl sm:text-[52px] sm:leading-[1.02]">Leaderboard</h1>
          <p className="mt-4 leading-relaxed text-muted">
            Every creator who signed in with X and has a scored post, ordered by all-time points. The board syncs every {data?.sync.intervalHours ?? 6} hours, and your place at each sync sets your tier.
          </p>
        </div>
        <dl data-fx="cols" className="grid grid-cols-3 gap-5 sm:gap-10 [&_dd]:text-[28px] sm:[&_dd]:text-4xl">
          <div>
            <dt className="label">Ranked</dt>
            <dd className="mt-1.5 text-4xl font-semibold tracking-[-0.04em]">{data ? <NumberTicker value={data.ranked} /> : <span className="num text-faint">0</span>}</dd>
          </div>
          <div>
            <dt className="label">Rank 1 points</dt>
            <dd className="mt-1.5 text-4xl font-semibold tracking-[-0.04em]">{leader ? <NumberTicker value={leader.totalPoints} format={(n) => num(n, 1)} /> : <span className="num text-faint">0</span>}</dd>
          </div>
          <div>
            <dt className="label">Last snapshot</dt>
            <dd className="num mt-1.5 text-4xl font-semibold tracking-[-0.04em]">
              {snap?.latest && now !== null ? ago(now - new Date(snap.latest.asOf).getTime()) : <span className="text-faint">None</span>}
            </dd>
          </div>
        </dl>
      </header>

      {board.error && <Notice tone="red">{board.error}</Notice>}
      {data && now !== null ? <SyncPanel data={data} now={now} due={due} /> : <Skeleton className="h-[188px]" />}

      {data && board.entries.length > 0 && <Podium entries={board.entries.slice(0, 3)} me={w.address} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="mb-4">
            <Tabs
              tabs={[
                { id: "creators", label: "Creators" },
                { id: "circles", label: circlesEnabled ? "Circles" : "Circles (Coming soon)" },
              ]}
              value={view}
              onChange={setView}
            />
          </div>
          {view === "creators" ? (
            <Board board={board} me={w.address} />
          ) : circlesEnabled ? (
            <CircleBoard version={version} />
          ) : (
            <Empty title="Circles">Coming soon</Empty>
          )}
        </div>
        <aside className="min-w-0 space-y-6">
          <Standing data={data} />
          {data && <Zones data={data} myTier={w.me?.tier ?? 0} />}
          <HowItWorks hours={data?.sync.intervalHours ?? 6} />
        </aside>
      </div>
    </div>
  );
}

function ago(ms: number) {
  if (ms < 3_600_000) return `${Math.max(1, Math.floor(ms / 60_000))}m ago`;
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  return d > 0 ? `${d}d ${h}h ago` : `${h}h ago`;
}

/** The sync clock: when the board last synced, when it syncs next, and what moved at the last sync. */
function SyncPanel({ data, now, due }: { data: R; now: number; due: boolean }) {
  const { sync, movement } = data;
  const left = new Date(sync.nextSyncAt).getTime() - now;
  const lastLocal = localTime(sync.syncedAt);
  const nextLocal = localTime(sync.nextSyncAt);
  return (
    <section aria-labelledby="sync-title" data-fx="frame" className="relative overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface">
      <h2 id="sync-title" className="sr-only">
        Leaderboard sync
      </h2>
      <div data-fx="cols" className="grid gap-x-8 gap-y-5 px-5 pb-2 pt-5 sm:px-6 md:grid-cols-[auto_auto_minmax(0,1fr)]">
        <div>
          <div className="label">Last sync</div>
          <div className="num mt-1 text-2xl font-semibold tracking-[-0.03em]">{utcTime(sync.syncedAt)}</div>
          <div className="mt-0.5 text-xs text-muted">{lastLocal ? `${lastLocal} your time` : "Points scored up to this moment"}</div>
        </div>
        <div className="md:border-l md:border-line md:pl-8">
          <div className="label">Next sync</div>
          <div className="num mt-1 text-2xl font-semibold tracking-[-0.03em]" aria-live="off">
            {due ? "Syncing" : countdown(left)}
          </div>
          <div className="mt-0.5 text-xs text-muted">
            At {utcTime(sync.nextSyncAt)}
            {nextLocal ? `, ${nextLocal} your time` : ""}
          </div>
        </div>
        <div className="md:pl-4">
          <SyncRail sync={sync} now={now} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line bg-canvas/60 px-5 py-3 text-sm sm:px-6">
        <p className="text-muted">
          <span className="font-medium text-ink">Points count the moment a post is scored.</span> Rank, tier and mindshare move only at a sync, four times a day.
        </p>
        {movement.compared && (
          <dl data-fx="seq" className="flex gap-5" aria-label="Changes at the last sync">
            {(
              [
                ["Climbed", movement.up, "text-emerald"],
                ["Dropped", movement.down, "text-red"],
                ["New", movement.new, "text-cobalt"],
                ["Tier ups", movement.tierUps, "text-ink"],
              ] as const
            ).map(([k, v, tone]) => (
              <div key={k} className="flex items-baseline gap-1.5">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className={cx("num font-semibold", v > 0 ? tone : "text-faint")}>{num(v)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <Trace />
    </section>
  );
}

/** The top three. Rank 1 is set wider; 2 and 3 show how far behind rank 1 they are. Empty places stay open. */
function Podium({ entries, me }: { entries: RankEntry[]; me: string | null }) {
  const slots = [0, 1, 2].map((i) => entries[i] ?? null);
  const top = entries[0]?.totalPoints ?? 0;
  return (
    <ol aria-label="Top three" data-fx="frame cols" className="relative grid overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface md:grid-cols-[1.3fr_1fr_1fr]">
      {slots.map((e, i) => {
        const mine = !!e && same(e.address, me);
        return (
          <li
            key={e?.address ?? `open-${i}`}
            className={cx("relative flex flex-col px-5 pb-5 pt-4 sm:px-6 md:min-h-48", i > 0 && "border-t border-line md:border-l md:border-t-0", i === 0 && "before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-violet")}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <span className={cx("num font-semibold leading-none tracking-[-0.06em]", i === 0 ? "text-[48px] md:text-[72px]" : "text-[40px] md:text-[56px]", e ? "text-ink" : "text-line-strong")}>{i + 1}</span>
                {e && <Move change={e.change} isNew={e.isNew} />}
              </div>
              {e && <TierChip tier={e.tier} name={e.tierName} />}
            </div>
            {e ? (
              <>
                <div className="mt-auto flex items-center gap-3 pt-4 md:pt-6">
                  <Avatar seed={e.address} label={who(e)} src={mediaSrc(e.avatarUrl)} size={i === 0 ? 44 : 36} />
                  <div className="min-w-0">
                    <div className={cx("truncate font-semibold tracking-[-0.02em]", i === 0 ? "text-lg" : "text-base")}>
                      <Link href={profileHref(e)} className="hover:underline">
                        {who(e)}
                      </Link>
                      {mine && <span className="ml-1.5 text-xs font-normal text-muted">you</span>}
                    </div>
                    {e.xHandle && e.displayName && <div className="truncate text-xs text-muted">@{e.xHandle}</div>}
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 items-end gap-3">
                  <div>
                    <div className="label">Points</div>
                    <div className={cx("mt-1 font-semibold tracking-[-0.04em]", i === 0 ? "text-3xl" : "text-2xl")}>
                      <NumberTicker value={e.totalPoints} format={(n) => num(n, 1)} />
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="label">{i === 0 ? "Mindshare" : "Behind #1"}</div>
                    <div className="num mt-1 text-sm font-medium">{i === 0 ? pct(e.mindshareBps) : `${num(Math.max(0, top - e.totalPoints), 1)} pts`}</div>
                  </div>
                </div>
              </>
            ) : (
              <p className="mt-auto pt-4 text-sm text-muted md:pt-6">Open. The next creator with a scored post can take this place at a sync.</p>
            )}
          </li>
        );
      })}
      <Trace />
    </ol>
  );
}

type BoardState = ReturnType<typeof useBoard>;

/** The table: tier zones separated by their cut-off lines, movement since the last sync, search and tier filter, and your own row pinned. */
function Board({ board, me }: { board: BoardState; me: string | null }) {
  const data = board.data;
  const [q, setQ] = useState("");
  const [tier, setTier] = useState<number | "all">("all");
  const [flash, setFlash] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const leaderPts = board.entries[0]?.totalPoints ?? 0;

  const counts = useMemo(() => {
    const m = new Map<number, number>();
    for (const e of board.entries) m.set(e.tier, (m.get(e.tier) ?? 0) + 1);
    return m;
  }, [board.entries]);
  const query = q.trim().toLowerCase().replace(/^@/, "");
  const filtering = query.length > 0 || tier !== "all";
  const rows = useMemo(
    () =>
      board.entries.filter(
        (e) => (tier === "all" || e.tier === tier) && (!query || (e.displayName ?? "").toLowerCase().includes(query) || (e.xHandle ?? "").toLowerCase().includes(query) || e.address.toLowerCase().includes(query)),
      ),
    [board.entries, tier, query],
  );
  const mine = data?.me ?? null;
  const mineVisible = !!mine && rows.some((e) => same(e.address, mine.address));

  const jump = useCallback(async () => {
    if (!mine) return;
    setQ("");
    setTier("all");
    if (board.entries.length < mine.rank) await board.loadMore(mine.rank);
    window.setTimeout(() => {
      const el = rowRefs.current.get(mine.address.toLowerCase());
      el?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      setFlash(mine.address.toLowerCase());
      window.setTimeout(() => setFlash(null), 1600);
    }, 60);
  }, [mine, board]);

  if (board.loading && !data) return <Skeleton className="h-80" />;
  if (!data?.entries.length)
    return (
      <Card>
        <Empty title="Nobody is on the board yet">
          Creators enter once they have signed in with X and have a scored post. The next sync is at {utcTime(data?.sync.nextSyncAt ?? Date.now())}.
        </Empty>
      </Card>
    );

  const tierIds = [...counts.keys()].sort((a, b) => b - a);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-56">
          <span className="sr-only">Search the leaderboard</span>
          <svg aria-hidden viewBox="0 0 16 16" className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-faint">
            <path d="M7 12.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11Zm7 1.5-3.2-3.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, @handle or address" className={cx(fieldCls, "h-9 pl-8 text-sm")} />
        </label>
        <div role="radiogroup" aria-label="Filter by tier" className="flex max-w-full gap-1 overflow-x-auto [scrollbar-width:none]">
          <TierFilter active={tier === "all"} onClick={() => setTier("all")}>
            All <span className="num text-faint">{num(board.entries.length)}</span>
          </TierFilter>
          {tierIds.map((t) => {
            const e = board.entries.find((x) => x.tier === t)!;
            return (
              <TierFilter key={t} active={tier === t} onClick={() => setTier(tier === t ? "all" : t)}>
                <span className={cx("inline-block size-2 rounded-[2px]", TIER_SWATCH[t])} aria-hidden />
                {e.tierName} <span className="num text-faint">{num(counts.get(t) ?? 0)}</span>
              </TierFilter>
            );
          })}
        </div>
      </div>

      <div data-fx="frame" className="relative rounded-[var(--radius-panel)] border border-line bg-surface">
        {rows.length === 0 ? (
          <div className="px-5">
            <Empty title="No creator matches">Nothing in the loaded rows matches that search. Clear it, or load more of the board.</Empty>
          </div>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">
              Creators by all-time points at the {utcTime(data.sync.syncedAt)} sync, with the change since the sync before
            </caption>
            <thead>
              <tr data-fx="cols" className="border-b border-line text-left">
                <th scope="col" className="label w-[76px] py-3 pl-5 pr-1 font-medium">
                  Rank
                </th>
                <th scope="col" className="label px-2 py-3 font-medium">
                  Creator
                </th>
                <th scope="col" className="label hidden px-2 py-3 font-medium sm:table-cell">
                  Tier
                </th>
                <th scope="col" className="label px-2 py-3 text-right font-medium">
                  Points
                </th>
                <th scope="col" className="label hidden px-2 py-3 text-right font-medium md:table-cell">
                  Mindshare
                </th>
                <th scope="col" className="label hidden whitespace-nowrap py-3 pl-2 pr-5 text-right font-medium xl:table-cell">
                  Smart eng.
                </th>
              </tr>
            </thead>
            <tbody data-fx="rows">
              {rows.map((e, i) => {
                const mineRow = same(e.address, me);
                const nextRow = rows[i + 1];
                const cut = !filtering && nextRow && nextRow.tier !== e.tier;
                return (
                  <Fragment key={e.address}>
                    <tr
                      ref={(el) => {
                        if (el) rowRefs.current.set(e.address.toLowerCase(), el);
                      }}
                      aria-current={mineRow ? "true" : undefined}
                      className={cx(
                        "fx-row group transition-colors duration-[600ms]",
                        !cut && i < rows.length - 1 && "border-b border-line",
                        mineRow ? "bg-sunken/70 shadow-[inset_3px_0_0_var(--c-ink)]" : "hover:bg-sunken/40",
                        flash === e.address.toLowerCase() && "bg-cobalt-soft",
                      )}
                    >
                      <td className="py-3 pl-5 pr-1">
                        <div className="flex items-center gap-2">
                          <span className="num w-7 font-semibold">{e.rank}</span>
                          <Move change={e.change} isNew={e.isNew} />
                        </div>
                      </td>
                      <td className="w-full max-w-0 px-2 py-2.5">
                        <div className="flex items-center gap-3">
                          <Avatar seed={e.address} label={who(e)} src={mediaSrc(e.avatarUrl)} size={30} />
                          <div className="min-w-0">
                            <div className="truncate font-medium">
                              <Link href={profileHref(e)} className="hover:underline">
                                {who(e)}
                              </Link>
                              {mineRow && <span className="ml-1.5 text-xs font-normal text-muted">you</span>}
                            </div>
                            <div className="truncate text-xs text-muted">
                              {e.xHandle && e.displayName ? `@${e.xHandle}` : `${num(e.posts)} ${e.posts === 1 ? "post" : "posts"}`}
                              <span className="sm:hidden">
                                {", "}
                                {e.tierName}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="hidden px-2 py-2.5 sm:table-cell">
                        <TierChip tier={e.tier} name={e.tierName} />
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <NumberTicker value={e.totalPoints} format={(n) => num(n, 1)} className="block font-semibold" />
                        <div className="ml-auto mt-1 hidden h-[3px] w-16 overflow-hidden rounded-[1px] bg-sunken sm:block" aria-hidden>
                          <div data-fx="bar" className="h-full bg-ink/70" style={{ width: `${leaderPts > 0 ? (e.totalPoints / leaderPts) * 100 : 0}%` }} />
                        </div>
                      </td>
                      <td className="num hidden px-2 py-2.5 text-right md:table-cell">{pct(e.mindshareBps)}</td>
                      <td className="num hidden py-2.5 pl-2 pr-5 text-right text-muted xl:table-cell">{num(e.smartEngagement, 2)}</td>
                    </tr>
                    {cut && (
                      <tr aria-hidden>
                        <td colSpan={6} className="p-0">
                          <div className={cx("flex items-center gap-3 px-5", tierTone(e.tier).split(" ")[1])}>
                            <span className="h-px flex-1 bg-current opacity-50" />
                            <span className="py-1 text-[11px] font-medium">
                              {e.tierName} ends at rank {num(e.rank)}
                            </span>
                            <span className="h-px w-6 bg-current opacity-50" />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}

        {mine && !mineVisible && (
          <div className="sticky bottom-[calc(65px+env(safe-area-inset-bottom))] z-10 flex items-center gap-3 rounded-b-[var(--radius-panel)] border-t border-ink/15 bg-surface px-5 py-3 shadow-[inset_3px_0_0_var(--c-ink)] md:bottom-0">
            <span className="num w-7 font-semibold">{mine.rank}</span>
            <Move change={mine.change} isNew={mine.isNew} />
            <span className="min-w-0 flex-1 truncate text-sm">
              <span className="font-medium">You</span>
              <span className="text-muted">, {mine.tierName}</span>
            </span>
            <span className="num text-sm font-semibold">{num(mine.totalPoints, 1)}</span>
            <Button size="sm" variant="secondary" onClick={() => void jump()} loading={board.loadingMore}>
              Show my row
            </Button>
          </div>
        )}
        <Trace />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <span>
          Showing <span className="num font-medium text-ink">{num(board.entries.length)}</span> of <span className="num">{num(data.ranked)}</span>
        </span>
        {board.entries.length < data.ranked && (
          <Button variant="secondary" size="sm" onClick={() => void board.loadMore()} loading={board.loadingMore}>
            Show {num(Math.min(PAGE, data.ranked - board.entries.length))} more
          </Button>
        )}
      </div>
    </div>
  );
}

/** The strong colour of each tier, for the small swatch in the tier filter. */
const TIER_SWATCH: Record<number, string> = { 1: "bg-faint", 2: "bg-silver", 3: "bg-amber", 4: "bg-emerald", 5: "bg-cobalt", 6: "bg-violet" };

function TierFilter({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cx(
        "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] px-3 text-[13px] font-medium ring-1 ring-inset transition-colors duration-[120ms]",
        active ? "bg-action text-action-ink ring-action [&_.text-faint]:text-action-ink/60" : "text-muted ring-line hover:text-ink hover:ring-line-strong",
      )}
    >
      {children}
    </button>
  );
}

/** Your place at the last sync, the points waiting for the next one, and the distance to the next tier. */
function Standing({ data }: { data: R | null }) {
  const w = useWallet();
  if (!w.address)
    return (
      <Card>
        <PanelHead title="Your standing">Connect a wallet to see your place, what moved at the last sync, and how far the next tier is.</PanelHead>
      </Card>
    );
  if (!w.me) return <Skeleton className="h-48" />;
  const r = w.me.ranking;
  const synced = r.syncedPoints ?? r.totalPoints;
  const waiting = Math.max(0, Math.round((r.totalPoints - synced) * 10) / 10);
  const next = data ? utcTime(data.sync.nextSyncAt) : r.sync ? utcTime(r.sync.nextSyncAt) : "the next sync";
  return (
    <Card>
      <PanelHead title="Your standing" action={<TextLink href="/campaigns">Pick a campaign</TextLink>} />
      {r.rank > 0 ? (
        <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-8 gap-y-5">
          <div>
            <dt className="label">Rank</dt>
            <dd className="mt-1.5 flex items-baseline gap-2">
              <NumberTicker value={r.rank} format={(n) => `#${num(n)}`} className="text-[40px] font-semibold leading-none tracking-[-0.05em]" />
              <Move change={r.change} isNew={r.isNew} />
            </dd>
            <dd className="mt-1.5 text-xs text-muted">of {num(r.ranked)} at the last sync</dd>
          </div>
          <div>
            <dt className="label">Tier</dt>
            <dd className="mt-3">
              <TierChip tier={w.me.tier} name={w.me.tierName} className="text-sm" />
            </dd>
          </div>
        </dl>
      ) : (
        <div className="mt-4">
          <div className="text-[15px] font-semibold">Not on the board yet</div>
          <p className="mt-1 text-sm text-muted">
            {r.totalPoints > 0 ? `Your ${num(r.totalPoints, 1)} points enter the board at the ${next} sync.` : "Get one post on X scored. It enters the board at the next sync, at Stone."}
          </p>
        </div>
      )}
      {r.rank > 0 && (
        <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-control)] border border-line bg-line">
          <div className="bg-surface px-3.5 py-3">
            <div className="label">On the board</div>
            <NumberTicker value={synced} format={(n) => num(n, 1)} className="mt-1 block text-lg font-semibold" />
          </div>
          <div className="bg-surface px-3.5 py-3">
            <div className="label">Waiting for {next.replace(" UTC", "")}</div>
            <div className={cx("num mt-1 text-lg font-semibold", waiting > 0 ? "text-emerald" : "text-faint")}>{waiting > 0 ? `+${num(waiting, 1)}` : "0"}</div>
          </div>
        </div>
      )}
      {r.rank > 0 && (
        <div className="mt-5">
          <TierProgress ranking={r} />
        </div>
      )}
      <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
        Live now: {num(w.me.live.points, 1)} points from {num(w.me.live.scoredPosts)} {w.me.live.scoredPosts === 1 ? "post" : "posts"}, {num(w.me.live.smartEngagement, 2)} smart engagement,{" "}
        {pct(w.me.live.mindshareBps)} mindshare.
      </p>
    </Card>
  );
}

/** Tier zones: who holds each tier at this sync, by rank. Your own zone is marked. */
function Zones({ data, myTier }: { data: R; myTier: number }) {
  const tiers = [...data.tiers].filter((t) => t.id > 0).reverse();
  return (
    <Card>
      <PanelHead title="Tier zones">
        Cut by rank among {num(data.ranked)} ranked {data.ranked === 1 ? "creator" : "creators"}. Rank 1 is always {tiers[0]?.name}.
      </PanelHead>
      <ol data-fx="rows" className="mt-4 space-y-1">
        {tiers.map((t) => {
          const mine = t.id === myTier;
          return (
            <li key={t.id} className={cx("rounded-[var(--radius-control)] px-3 py-2.5", mine ? "bg-sunken ring-1 ring-inset ring-line-strong" : "")}>
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <TierChip tier={t.id} name={t.name} className="text-[13px]" />
                  {mine && <span className="text-xs font-medium">You</span>}
                </span>
                <span className="text-[13px] text-muted">
                  {t.topPct === 100 ? "Everyone ranked" : `Top ${t.topPct}%`}
                  {t.cutoffRank && t.topPct !== 100 ? <span className="num">, {t.cutoffRank === 1 ? "rank 1" : `ranks 1–${num(t.cutoffRank)}`}</span> : null}
                </span>
              </div>
              <p className="mt-1 text-[13px] leading-snug text-muted">{t.perks}</p>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function HowItWorks({ hours }: { hours: number }) {
  return (
    <Card>
      <PanelHead title="How the board moves" />
      <dl className="mt-3 space-y-3 text-[13px]">
        <div>
          <dt className="font-medium">Sync</dt>
          <dd className="mt-0.5 text-muted">
            Every {hours} hours, at 00:00, 06:00, 12:00 and 18:00 UTC, the board takes everything scored up to that moment. Rank, tier and mindshare change only then; the arrows show the
            change since the sync before.
          </dd>
        </div>
        <div>
          <dt className="font-medium">Mindshare</dt>
          <dd className="mt-0.5 text-muted">
            {Math.round((1 - SMART_ENGAGEMENT.mindshareWeight) * 100)}% from your all-time points, raised to the power {SCORING.alpha} before the shares are taken.{" "}
            {Math.round(SMART_ENGAGEMENT.mindshareWeight * 100)}% from smart engagement: replies and quotes from other ranked creators, weighted by their tier (
            {SMART_ENGAGEMENT.tierWeight.slice(1).join(", ")} from Stone to Legend).
          </dd>
        </div>
        <div>
          <dt className="font-medium">On chain</dt>
          <dd className="mt-0.5 text-muted">
            A sync that changes the standings publishes them as one Merkle root. Anyone can challenge it for {SCORING.challengeHours} hours; after that it is final, and your Passport and gate
            claims prove your place against it.
          </dd>
        </div>
        <div>
          <dt className="font-medium">Not counted</dt>
          <dd className="mt-0.5 text-muted">Likes, reposts, and engagement from accounts that are not on the board.</dd>
        </div>
      </dl>
    </Card>
  );
}

/** Circles: creators joined by smart engagement, a reply or quote on another creator's scored post. */
function CircleBoard({ version }: { version: number }) {
  const w = useWallet();
  const { data, error, loading } = useApi<C>(`/v1/circles?v=${version}`);
  if (error) return <Notice tone="red">{error}</Notice>;
  if (loading && !data) return <Skeleton className="h-64" />;
  const list = data?.circles ?? [];
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-muted">
        A circle forms when ranked creators reply to or quote each other&apos;s scored posts on X. Circles are ordered by their members&apos; combined points at the last sync.
      </p>
      {list.length === 0 ? (
        <Card>
          <Empty title="No circles yet">
            The first one forms when a ranked creator replies to or quotes another creator&apos;s scored post, and logs it under Smart engagement on their profile.
          </Empty>
        </Card>
      ) : (
        <ol data-fx="rows" className="space-y-3">
          {list.map((c) => {
            const mine = !!data?.mine && data.mine.rank === c.rank;
            const lead = c.lead.xHandle ? `@${c.lead.xHandle}` : (c.lead.displayName ?? shortAddr(c.lead.address));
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
                  <NumberTicker value={c.totalPoints} format={(n) => num(n, 1)} className="text-lg font-semibold" />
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
                <ul data-fx="seq" className="mt-4 flex flex-wrap gap-2">
                  {c.members.map((m) => {
                    const you = same(m.address, w.address);
                    const name = m.xHandle ? `@${m.xHandle}` : (m.displayName ?? shortAddr(m.address));
                    return (
                      <li key={m.address} className="flex items-center gap-2 rounded-[var(--radius-control)] border border-line py-1 pl-1 pr-2.5 text-[13px]">
                        <Avatar seed={m.address} label={name} src={mediaSrc(m.avatarUrl)} size={22} />
                        <Link href={profileHref(m)} className="font-medium hover:underline">
                          {name}
                        </Link>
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
