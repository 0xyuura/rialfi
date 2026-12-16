"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { RLO_CONFIG, SCORING, SMART_ENGAGEMENT, TIERS } from "@rialfi/core/client";
import { useWallet } from "@/lib/wallet";
import { useApi } from "@/lib/use-api";
import type { CampaignCard as C, Me } from "@/lib/api";
import { num, pct, rlo, weight } from "@/lib/format";
import { CampaignList } from "@/components/campaign-card";
import { CheckInCard } from "@/components/checkin";
import { TierProgress } from "@/components/tier";
import { ConnectModal } from "@/components/shell";
import { ConnectXModal } from "@/components/connect-x";
import { Button, ButtonLink, Card, Metric, PanelHead, Skeleton, TextLink, cx } from "@/components/ui";

const BPS = 10_000n;
const deposit = RLO_CONFIG.baseSubmitFee;
const refund = (deposit * RLO_CONFIG.passRefundBps) / BPS;
const boostedDeposit = (deposit * (BPS - RLO_CONFIG.boostedDiscountBps)) / BPS;
const W = SCORING.qualWeights;

/* ------------------------------------------------------------------ visitor */

/** The rubric the judges apply, read from the scoring code. Shown instead of a made-up result. */
function Scoresheet() {
  const rows: Array<[string, ReactNode]> = [
    ["Must pass", "About Rialo, accurate, follows the rules, original"],
    [
      "Quality",
      <>
        Depth <span className="tabular-nums">{weight(W.ep)}</span>, technical accuracy <span className="tabular-nums">{weight(W.tq)}</span>, original media <span className="tabular-nums">{weight(W.me)}</span>
      </>,
    ],
    [
      "Engagement",
      <>
        <span className="tabular-nums">{weight(SCORING.submissionMix.eng)}</span> of the score, log scale, so small accounts can compete
      </>,
    ],
    ["Judges", `3 AI models, median score. 2 more join if they disagree by over ${SCORING.escalationSpread} points`],
    ["Tier", `Your rank by total points. The top ${TIERS[5].topPct}% are ${TIERS[5].name}, the top ${TIERS[4].topPct}% ${TIERS[4].name}`],
    [
      "Mindshare",
      <>
        {weight(1 - SMART_ENGAGEMENT.mindshareWeight)} your share of this epoch&apos;s points, {weight(SMART_ENGAGEMENT.mindshareWeight)} replies and quotes you get on X from ranked creators
      </>,
    ],
    ["You get back", "Every verdict with the reason, and a tip for the next post"],
  ];
  return (
    <div className="rounded-[var(--radius-panel)] border border-line bg-surface">
      <div className="border-b border-line px-5 py-3 text-sm font-semibold">What the judges look at</div>
      <dl className="divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4 px-5 py-3 text-sm">
            <dt className="text-muted">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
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
    <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface">
      <table className="w-full text-left text-sm">
        <thead className="sr-only">
          <tr>
            <th>Case</th>
            <th>Cost</th>
            <th>What happens</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(([k, cost, d]) => (
            <tr key={k} className="align-top">
              <th scope="row" className="px-5 py-3.5 font-semibold sm:w-[34%]">
                {k}
                <span className="mt-1 block text-[13px] font-normal text-muted sm:hidden">{d}</span>
              </th>
              <td className="whitespace-nowrap font-semibold tabular-nums px-5 py-3.5 text-right sm:w-[18%] sm:text-left">{cost}</td>
              <td className="hidden px-5 py-3.5 text-muted sm:table-cell">{d}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Landing({ campaigns }: { campaigns: C[] | null }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-20">
      <section className="grid gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start">
        <div>
          <h1 className="max-w-xl text-[2.5rem] leading-[1.08] sm:text-5xl">Get your posts about Rialo scored, with the reasons.</h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted">
            Paste a link to your post on X. Three AI judges score it and tell you why. Passing posts earn points, your total points set your rank and tier, and Rialo partners open testnet access, allowlists and grants by tier.
          </p>
          <ol className="mt-8 max-w-xl space-y-2.5 text-[15px]">
            {["Connect an EVM wallet. It takes one signature and no fee.", "Connect X by posting a one-time code. No X login needed.", "Check in, then submit your first post. That one is free."].map((s, i) => (
              <li key={s} className="flex gap-3">
                <span className="num w-4 shrink-0 text-muted">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Button size="lg" onClick={() => setOpen(true)}>
              Connect wallet
            </Button>
            <TextLink href="/campaigns">See open campaigns</TextLink>
          </div>
        </div>
        <Scoresheet />
      </section>

      <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)]">
        <div>
          <h2 className="text-2xl">What it costs</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">The deposit is there to keep spam out. A post that passes gets most of it back, and nothing is charged until the automatic checks have passed.</p>
        </div>
        <Costs />
      </section>

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <h2 className="text-2xl">Open campaigns</h2>
          <TextLink href="/campaigns">All campaigns</TextLink>
        </div>
        <CampaignList items={campaigns?.slice(0, 5)} loading={!campaigns} />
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{today}</p>
          <h1 className="mt-0.5 text-3xl sm:text-[2.25rem]">{me.displayName ? `Today, ${me.displayName}` : "Today"}</h1>
        </div>
        <ButtonLink href="/submit" size="lg">
          Submit a post
        </ButtonLink>
      </div>

      {!onboardingDone && <GettingStarted me={me} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card>
            <div className="grid grid-cols-3 gap-4">
              <Metric
                label="Rank"
                value={me.ranking.rank > 0 ? `#${num(me.ranking.rank)}` : "None"}
                text={me.ranking.rank === 0}
                hint={me.ranking.rank > 0 ? `of ${num(me.ranking.ranked)} by total points` : "No scored post yet"}
              />
              <Metric label="Tier" value={me.tierName} text hint={me.tier > 0 ? `${num(me.ranking.totalPoints, 1)} points in total` : me.onboarding.identityLinked ? "Set by your rank" : "Link X to start"} />
              <Metric label="Streak" value={me.checkin.currentStreak} unit={me.checkin.currentStreak === 1 ? "day" : "days"} hint={me.checkin.checkedInToday ? "Checked in today" : "Not checked in yet"} />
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
          </Card>
          <CheckInCard status={me.checkin} onDone={() => void w.refreshMe()} />
        </div>

        <div className="space-y-6">
          <Card>
            <PanelHead title="Suggested campaign">{mission ? "Matched to your tier." : null}</PanelHead>
            {mission ? (
              <>
                <h3 className="mt-4 text-lg leading-snug">{mission.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{mission.teaser}</p>
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
                  <ButtonLink href={`/submit?campaign=${mission.slug}`}>Submit for this</ButtonLink>
                  <TextLink href={`/campaigns/${mission.slug}`}>How it is scored</TextLink>
                </div>
              </>
            ) : (
              <Skeleton className="mt-4 h-28" />
            )}
          </Card>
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
