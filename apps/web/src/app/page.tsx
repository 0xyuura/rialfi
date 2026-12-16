"use client";

import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { RLO_CONFIG, SCORING, SMART_ENGAGEMENT, TIERS } from "@rialfi/core/client";
import { useWallet } from "@/lib/wallet";
import { useApi } from "@/lib/use-api";
import type { CampaignCard as C, Me, RankEntry, Ranking } from "@/lib/api";
import { num, pct, rlo, shortAddr, timeLeft, weight } from "@/lib/format";
import { CampaignGrid } from "@/components/campaign-card";
import { Avatar, NumberTicker, SpotlightCard, TierChip, avatarColor, tierTone } from "@/components/fx";
import { CheckInCard } from "@/components/checkin";
import { TierProgress } from "@/components/tier";
import { ConnectModal } from "@/components/shell";
import { ConnectXModal } from "@/components/connect-x";
import { Arrow, Button, ButtonLink, Card, Metric, PanelHead, Skeleton, TextLink, cx } from "@/components/ui";

const BPS = 10_000n;
const deposit = RLO_CONFIG.baseSubmitFee;
const refund = (deposit * RLO_CONFIG.passRefundBps) / BPS;
const boostedDeposit = (deposit * (BPS - RLO_CONFIG.boostedDiscountBps)) / BPS;
const W = SCORING.qualWeights;

/* ------------------------------------------------------------------ visitor */

interface EpochNow {
  epochId: number;
  endsAt: string;
  totalSubmissions: number;
  activeCreators: number;
}

const who = (e: RankEntry) => e.displayName ?? (e.xHandle ? `@${e.xHandle}` : shortAddr(e.address));

/** The live epoch, read from the API, in the pill above the headline. */
function EpochPill({ epoch }: { epoch: EpochNow | null }) {
  return (
    <Link href="/ranking" className="group inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 py-1 pl-1 pr-3 text-[13px] shadow-[var(--shadow-panel)] backdrop-blur transition-colors hover:border-line-strong">
      <span className="rounded-full bg-cobalt px-2 py-0.5 text-xs font-semibold text-cobalt-ink">{epoch ? `Epoch ${epoch.epochId}` : "Epoch"}</span>
      <span className="text-muted">{epoch ? <>Open, {timeLeft(epoch.endsAt)}</> : "Loading"}</span>
      <Arrow />
    </Link>
  );
}

function Stat({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="px-4 py-5 text-center sm:px-6">
      <div className="text-3xl font-medium tracking-tight sm:text-4xl">{value === null ? <span className="num text-faint">0</span> : <NumberTicker value={value} format={(n) => num(Math.round(n))} />}</div>
      <div className="mt-1 text-[13px] text-muted">{label}</div>
    </div>
  );
}

/** The real ranking, top five, framed like a window with a travelling light (magicui Border Beam). */
function LivePreview({ ranking, epoch }: { ranking: Ranking | null; epoch: EpochNow | null }) {
  const top = ranking?.entries.slice(0, 5) ?? [];
  const shareTotal = top.reduce((a, e) => a + e.mindshareBps, 0);
  return (
    <div className="fx-beam rounded-[22px] border border-line bg-surface/70 p-2 shadow-[0_30px_80px_-40px_rgb(0_0_0/0.45)] backdrop-blur">
      <div className="flex items-center justify-between px-3 pb-2 pt-1 text-xs text-muted">
        <span className="font-semibold text-ink">Live ranking</span>
        <span>{epoch ? `Epoch ${epoch.epochId}, all-time points` : ""}</span>
      </div>
      <div className="grid gap-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="rounded-[16px] border border-line bg-surface">
          {!ranking ? (
            <Skeleton className="m-4 h-48" />
          ) : !top.length ? (
            <div className="px-5 py-10 text-center text-sm text-muted">Nobody is ranked yet. The first scored post on X opens the ranking.</div>
          ) : (
            <ol className="divide-y divide-line">
              {top.map((e) => (
                <li key={e.address} className="flex items-center gap-3 px-4 py-3">
                  <span className="num w-5 text-sm text-muted">{e.rank}</span>
                  <Avatar seed={e.address} label={who(e)} size={32} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{who(e)}</span>
                  <TierChip tier={e.tier} name={e.tierName} />
                  <span className="num w-16 text-right text-sm">{num(e.totalPoints, 1)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="flex flex-col rounded-[16px] border border-line bg-surface p-4">
          <div className="text-sm font-semibold">Mindshare this epoch</div>
          <p className="mt-0.5 text-xs text-muted">Share of the epoch&apos;s points and smart engagement among the top five.</p>
          {top.length > 0 && shareTotal > 0 ? (
            <>
              <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-sunken" role="img" aria-label="Mindshare split among the top five">
                {top.map((e) => (
                  <span key={e.address} className="h-full border-r-2 border-surface last:border-r-0" style={{ width: `${(e.mindshareBps / shareTotal) * 100}%`, background: avatarColor(e.address) }} />
                ))}
              </div>
              <ul className="mt-4 space-y-2 text-[13px]">
                {top.map((e) => (
                  <li key={e.address} className="flex items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: avatarColor(e.address) }} />
                    <span className="min-w-0 flex-1 truncate">{who(e)}</span>
                    <span className="num">{pct(e.mindshareBps)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-4 text-[13px] text-muted">{ranking ? "No mindshare yet this epoch." : ""}</p>
          )}
          <div className="flex-1" />
          <TextLink href="/ranking" className="mt-4">
            Full ranking
          </TextLink>
        </div>
      </div>
    </div>
  );
}

const GATES = [
  ["About Rialo", "The post is about Rialo, not a passing mention."],
  ["Accurate", "Claims about Rialo check out against the docs."],
  ["Follows the rules", "The campaign brief and X's rules are kept."],
  ["Original", "Not a copy of another post, by you or anyone."],
] as const;

function BentoCell({ title, children, className, delay = 0 }: { title: string; children: ReactNode; className?: string; delay?: number }) {
  return (
    <div className={cx("fx-rise flex flex-col rounded-[var(--radius-panel)] border border-line bg-surface p-5 shadow-[var(--shadow-panel)] sm:p-6", className)} style={{ "--d": `${delay}ms` } as CSSProperties}>
      <h3 className="text-lg">{title}</h3>
      {children}
    </div>
  );
}

/** How a post is scored: every cell holds the real rule and its number from the scoring code (magicui Bento Grid). */
function HowScoring() {
  const quality: Array<[string, number]> = [
    ["Technical accuracy", W.tq],
    ["Depth", W.ep],
    ["Original media", W.me],
  ];
  const ladder = [...TIERS].filter((t) => t.id > 0);
  const msw = SMART_ENGAGEMENT.mindshareWeight;
  return (
    <section aria-labelledby="how" className="space-y-6">
      <div className="mx-auto max-w-2xl text-center">
        <h2 id="how" className="text-3xl sm:text-4xl">
          What the judges look at
        </h2>
        <p className="mt-3 text-muted">Read straight from the scoring code. You get every verdict back with the reason, and a tip for the next post.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-6">
        <BentoCell title="Four gates, all must pass" className="md:col-span-3">
          <p className="mt-1 text-sm text-muted">A post that fails one gets no score.</p>
          <ul className="mt-5 grid gap-2.5 sm:grid-cols-2">
            {GATES.map(([g, d]) => (
              <li key={g} className="rounded-[var(--radius-control)] bg-sunken/70 p-3">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <svg aria-hidden viewBox="0 0 16 16" className="size-4 text-teal" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3.5 8.5l3 3 6-7" />
                  </svg>
                  {g}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted">{d}</p>
              </li>
            ))}
          </ul>
        </BentoCell>
        <BentoCell title="Quality, out of 5" className="md:col-span-3" delay={60}>
          <p className="mt-1 text-sm text-muted">Three scores, weighted into one.</p>
          <ul className="mt-5 space-y-4">
            {quality.map(([k, v]) => (
              <li key={k}>
                <div className="mb-1.5 flex justify-between text-sm">
                  <span>{k}</span>
                  <span className="num text-muted">{weight(v)}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-sunken">
                  <div className="h-full rounded-full bg-cobalt" style={{ width: `${v * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </BentoCell>
        <BentoCell title="Three judges, median score" className="md:col-span-2" delay={120}>
          <div className="mt-5 flex items-center gap-2" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={cx("grid size-9 place-items-center rounded-full text-xs font-semibold", i < 3 ? "bg-cobalt text-cobalt-ink" : "border border-dashed border-line-strong text-faint")}>
                {i < 3 ? "AI" : "+"}
              </span>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted">Two more join if the first three disagree by over {SCORING.escalationSpread} points.</p>
        </BentoCell>
        <BentoCell title={`Engagement counts ${weight(SCORING.submissionMix.eng)}`} className="md:col-span-2" delay={180}>
          <svg viewBox="0 0 200 70" className="mt-4 h-16 w-full text-teal" aria-hidden fill="none">
            <path d="M0 68 C 18 30, 40 18, 80 12 S 160 5, 200 3" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M0 68 H200" stroke="var(--c-line)" />
          </svg>
          <p className="mt-3 text-sm text-muted">On a log scale, so a small account with a good post can compete.</p>
        </BentoCell>
        <BentoCell title="Mindshare" className="md:col-span-2" delay={240}>
          <div className="mt-5 flex h-9 overflow-hidden rounded-full text-xs font-semibold">
            <span className="grid place-items-center bg-cobalt text-cobalt-ink" style={{ width: `${(1 - msw) * 100}%` }}>
              {weight(1 - msw)}
            </span>
            <span className="grid place-items-center bg-teal text-white dark:text-canvas" style={{ width: `${msw * 100}%` }}>
              {weight(msw)}
            </span>
          </div>
          <p className="mt-4 text-sm text-muted">
            Your share of the epoch&apos;s points, then replies and quotes you get on X from ranked creators.
          </p>
        </BentoCell>
        <BentoCell title="Your tier is your rank" className="md:col-span-6" delay={300}>
          <p className="mt-1 text-sm text-muted">Total points set your place in the ranking. Partners open testnet access, allowlists and grants by tier.</p>
          <ol className="mt-6 grid grid-cols-5 items-end gap-2 sm:gap-3">
            {ladder.map((t, i) => (
              <li key={t.id} className="min-w-0">
                <div className={cx("rounded-t-[12px] rounded-b-[6px]", tierTone(t.id))} style={{ height: `${36 + i * 22}px` }} />
                <div className="mt-2 truncate text-sm font-semibold">{t.name}</div>
                <div className="truncate text-xs text-muted">{t.topPct === 100 ? "Everyone ranked" : `Top ${t.topPct}%`}</div>
              </li>
            ))}
          </ol>
        </BentoCell>
      </div>
    </section>
  );
}

function Costs() {
  const rows: Array<[string, ReactNode, ReactNode]> = [
    ["Your first post", "Free", "Every new account gets one free submission."],
    ["Each post after that", `${rlo(deposit)} deposit`, `${rlo(refund)} comes back if the post passes all four gates. If it fails, half is burned and half goes to the appeal pool.`],
    ["On a day you check in with $RLO", `${rlo(boostedDeposit)} deposit`, `Checking in stakes ${rlo(RLO_CONFIG.checkinStake)}. You get the stake back after 7 days in a row.`],
    ["Duplicates and posts over the limit", "Nothing", `Caught before any judge runs. The limit is ${SCORING.quotas.dailyMax} posts a day, ${SCORING.quotas.weeklyMax} a week.`],
    ["Appealing a score", `${rlo(RLO_CONFIG.disputeBond)} bond`, "Five judges look again. If they agree with you, the bond comes back with a bonus of up to 50%."],
  ];
  return (
    <ul className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface shadow-[var(--shadow-panel)]">
      {rows.map(([k, cost, d], i) => (
        <li key={k} className={cx("grid gap-x-6 gap-y-1 px-5 py-4 sm:grid-cols-[minmax(0,14rem)_8.5rem_minmax(0,1fr)] sm:items-baseline", i > 0 && "border-t border-line")}>
          <span className="font-semibold">{k}</span>
          <span>
            <span className={cx("inline-flex rounded-full px-2.5 py-0.5 text-[13px] font-semibold tabular-nums", i === 0 ? "bg-teal-soft text-teal" : "bg-sunken")}>{cost}</span>
          </span>
          <span className="text-sm text-muted">{d}</span>
        </li>
      ))}
    </ul>
  );
}

function Landing({ campaigns }: { campaigns: C[] | null }) {
  const [open, setOpen] = useState(false);
  const epoch = useApi<EpochNow>("/v1/epochs/current").data;
  const ranking = useApi<Ranking>("/v1/ranking?limit=5").data;
  return (
    <div className="space-y-24 sm:space-y-28">
      <section className="relative">
        <div aria-hidden className="pointer-events-none absolute -top-24 bottom-0 left-1/2 w-screen -translate-x-1/2 overflow-hidden">
          <div className="fx-aurora" />
          <div className="fx-dots absolute inset-0" />
        </div>
        <div className="relative mx-auto max-w-3xl pt-6 text-center sm:pt-10">
          <div className="fx-rise">
            <EpochPill epoch={epoch} />
          </div>
          <h1 className="fx-rise mt-7 text-[2.75rem] leading-[1.02] tracking-[-0.04em] sm:text-6xl lg:text-7xl" style={{ "--d": "60ms" } as CSSProperties}>
            Get your posts about Rialo scored, with the reasons.
          </h1>
          <p className="fx-rise mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-muted" style={{ "--d": "120ms" } as CSSProperties}>
            Paste a link to your post on X. Three AI judges score it and tell you why. Passing posts earn points, your points set your rank and tier, and Rialo partners open access by tier.
          </p>
          <div className="fx-rise mt-9 flex flex-wrap items-center justify-center gap-3" style={{ "--d": "180ms" } as CSSProperties}>
            <Button size="lg" arrow onClick={() => setOpen(true)}>
              Connect wallet
            </Button>
            <ButtonLink href="/campaigns" size="lg" variant="secondary">
              See open campaigns
            </ButtonLink>
          </div>
          <ol className="fx-rise mx-auto mt-8 flex max-w-2xl flex-wrap justify-center gap-x-6 gap-y-2 text-[13px] text-muted" style={{ "--d": "240ms" } as CSSProperties}>
            {["Connect an EVM wallet, one signature", "Connect X with a posted code", "Your first post is free"].map((s, i) => (
              <li key={s} className="flex items-center gap-2">
                <span className="num grid size-5 place-items-center rounded-full bg-sunken text-[11px] text-ink">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </div>
        <div className="fx-rise relative mt-14" style={{ "--d": "320ms" } as CSSProperties}>
          <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-panel)] border border-line bg-line shadow-[var(--shadow-panel)] sm:grid-cols-4 [&>*]:bg-surface">
            <Stat label="Posts this epoch" value={epoch ? epoch.totalSubmissions : null} />
            <Stat label="Creators this epoch" value={epoch ? epoch.activeCreators : null} />
            <Stat label="Ranked creators" value={ranking ? ranking.ranked : null} />
            <Stat label="Open campaigns" value={campaigns ? campaigns.length : null} />
          </div>
          <LivePreview ranking={ranking} epoch={epoch} />
        </div>
      </section>

      <HowScoring />

      <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)]">
        <div>
          <h2 className="text-3xl">What it costs</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">The deposit is there to keep spam out. A post that passes gets most of it back, and nothing is charged until the automatic checks have passed.</p>
        </div>
        <Costs />
      </section>

      <section>
        <div className="mb-6 flex items-end justify-between gap-4">
          <h2 className="text-3xl">Open campaigns</h2>
          <TextLink href="/campaigns">All campaigns</TextLink>
        </div>
        <CampaignGrid items={campaigns?.slice(0, 6)} loading={!campaigns} />
      </section>
      <ConnectModal open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

/* ------------------------------------------------------------------ signed in */

function GettingStarted({ me }: { me: Me }) {
  const [xOpen, setXOpen] = useState(false);
  const steps = [
    { t: "Connect an EVM wallet", done: true, href: null, cta: null },
    { t: "Connect X", done: me.onboarding.identityLinked, href: null, cta: "Connect X" },
    { t: "Submit your first post", done: me.onboarding.firstSubmission, href: "/submit", cta: "Submit, free" },
  ];
  const next = steps.find((s) => !s.done);
  return (
    <Card>
      <PanelHead title="Getting started">
        {steps.filter((s) => s.done).length} of 3 done
      </PanelHead>
      <ol className="mt-4 grid gap-3 sm:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.t} className="flex items-center gap-3 text-sm">
            <span className={cx("num grid size-6 shrink-0 place-items-center rounded-full text-xs", s.done ? "bg-teal text-white dark:text-canvas" : s === next ? "ring-2 ring-inset ring-cobalt text-cobalt" : "text-muted ring-1 ring-inset ring-line-strong")}>
              {s.done ? <span aria-label="done">✓</span> : i + 1}
            </span>
            <span className={cx(s.done && "text-muted line-through decoration-line-strong")}>{s.t}</span>
            {s === next && s.cta && (s.href ? (
              <Link href={s.href} className="ml-auto whitespace-nowrap font-semibold text-cobalt hover:underline sm:ml-0">
                {s.cta} →
              </Link>
            ) : (
              <button onClick={() => setXOpen(true)} className="ml-auto whitespace-nowrap font-semibold text-cobalt hover:underline sm:ml-0">
                {s.cta} →
              </button>
            ))}
          </li>
        ))}
      </ol>
      <ConnectXModal open={xOpen} onClose={() => setXOpen(false)} />
    </Card>
  );
}

export default function Home() {
  const w = useWallet();
  const campaigns = useApi<C[]>("/v1/campaigns");
  if (!w.ready) return <Skeleton className="h-96" />;
  if (!w.address) return <Landing campaigns={campaigns.data} />;
  const me = w.me;
  if (!me) return <Skeleton className="h-96" />;

  const onboardingDone = me.onboarding.identityLinked && me.onboarding.firstSubmission;
  const mission = campaigns.data?.find((c) => c.minTier <= me.tier && c.difficulty === "beginner") ?? campaigns.data?.find((c) => c.minTier <= me.tier);
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long" });
  return (
    <div className="space-y-6">
      <div className="fx-rise flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar seed={me.address} label={me.identities.find((i) => i.platform === "x_manual")?.handle ?? me.displayName ?? "R"} size={52} />
          <div>
            <p className="text-sm text-muted">{today}</p>
            <h1 className="mt-0.5 text-3xl sm:text-4xl">{me.displayName ? `Today, ${me.displayName}` : "Today"}</h1>
          </div>
        </div>
        <ButtonLink href="/submit" size="lg" arrow>
          Submit a post
        </ButtonLink>
      </div>

      {!onboardingDone && <GettingStarted me={me} />}

      <div className="fx-rise grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]" style={{ "--d": "80ms" } as CSSProperties}>
        <div className="space-y-6">
          <Card className="relative overflow-hidden">
            <div aria-hidden className="fx-dots pointer-events-none absolute inset-0 opacity-60" />
            <div className="relative">
            <div className="grid grid-cols-3 gap-4">
              <Metric
                label="Rank"
                value={me.ranking.rank > 0 ? <NumberTicker value={me.ranking.rank} format={(n) => `#${num(Math.max(1, Math.round(n)))}`} /> : "None"}
                text={me.ranking.rank === 0}
                hint={me.ranking.rank > 0 ? `of ${num(me.ranking.ranked)} by total points` : "No scored post yet"}
              />
              <Metric label="Tier" value={me.tierName} text hint={me.tier > 0 ? `${num(me.ranking.totalPoints, 1)} points in total` : me.onboarding.identityLinked ? "Set by your rank" : "Link X to start"} />
              <Metric label="Streak" value={<NumberTicker value={me.checkin.currentStreak} />} unit={me.checkin.currentStreak === 1 ? "day" : "days"} hint={me.checkin.checkedInToday ? "Checked in today" : "Not checked in yet"} />
            </div>
            <div className="mt-6 border-t border-line pt-5">
              <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
                <span>{me.ranking.next.nextName ? <>Next tier: <b>{me.ranking.next.nextName}</b></> : <b>Top tier</b>}</span>
                <TextLink href="/ranking">Ranking</TextLink>
              </div>
              <TierProgress ranking={me.ranking} />
              <p className="mt-3 text-[13px] text-muted">
                This epoch so far: <span className="font-semibold tabular-nums text-ink">{num(me.currentEpoch.provisionalPoints, 1)}</span> points from {me.currentEpoch.scoredPosts} passing{" "}
                {me.currentEpoch.scoredPosts === 1 ? "post" : "posts"}, <span className="font-semibold tabular-nums text-ink">{pct(me.currentEpoch.mindshareBps)}</span> mindshare.
              </p>
            </div>
            </div>
          </Card>
          <CheckInCard status={me.checkin} onDone={() => void w.refreshMe()} />
        </div>

        <div className="space-y-6">
          <SpotlightCard as="section" className="p-5 sm:p-6">
            <PanelHead title="Suggested campaign">{mission ? "Matched to your tier." : null}</PanelHead>
            {mission ? (
              <>
                <h3 className="mt-4 text-lg leading-snug">{mission.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{mission.teaser}</p>
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
                  <ButtonLink href={`/submit?campaign=${mission.slug}`} arrow>
                    Submit for this
                  </ButtonLink>
                  <TextLink href={`/campaigns/${mission.slug}`}>How it is scored</TextLink>
                </div>
              </>
            ) : (
              <Skeleton className="mt-4 h-28" />
            )}
          </SpotlightCard>
          {me.perks && (
            <Card>
              <PanelHead title={`What ${me.tierName} gives you`} />
              <p className="mt-2 text-sm text-muted">{me.perks}.</p>
              <TextLink href="/passport" className="mt-3 inline-block">
                Partner access
              </TextLink>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
