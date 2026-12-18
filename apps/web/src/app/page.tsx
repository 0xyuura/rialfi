"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { RLO_BALANCE, RLO_CONFIG, SCORING, SMART_ENGAGEMENT, TIERS, TOP_TIER } from "@rialfi/core/client";
import { useWallet } from "@/lib/wallet";
import { useApi } from "@/lib/use-api";
import { mediaSrc, profileHref, type CampaignCard as C, type Me, type RankEntry, type Ranking } from "@/lib/api";
import { dateShort, num, pct, rlo, shortAddr, timeLeft, weight } from "@/lib/format";
import { CampaignGrid } from "@/components/campaign-card";
import { Avatar, NumberTicker, SpotlightCard, TierChip, Trace, avatarColor, tierTone } from "@/components/fx";
import { CheckInCard } from "@/components/checkin";
import { TierProgress } from "@/components/tier";
import { ConnectModal } from "@/components/shell";
import { ConnectXModal } from "@/components/connect-x";
import { Opening, type EpochNow } from "@/components/opening/opening";
import { Arrow, Button, ButtonLink, Card, Metric, PanelHead, Skeleton, TextLink, cx } from "@/components/ui";

const BPS = 10_000n;
const deposit = RLO_CONFIG.baseSubmitFee;
const refund = (deposit * RLO_CONFIG.passRefundBps) / BPS;
const boostedDeposit = (deposit * (BPS - RLO_CONFIG.boostedDiscountBps)) / BPS;
const W = SCORING.qualWeights;

/* ------------------------------------------------------------------ visitor */

const who = (e: RankEntry) => e.displayName ?? (e.xHandle ? `@${e.xHandle}` : shortAddr(e.address));

/** The epoch board: the live figures across the top, the top five underneath, all from the API. */
function EpochBoard({ ranking, epoch, campaigns }: { ranking: Ranking | null; epoch: EpochNow | null; campaigns: C[] | null }) {
  const top = ranking?.entries.slice(0, 5) ?? [];
  const maxShare = Math.max(1, ...top.map((e) => e.mindshareBps));
  const figs: Array<[string, number | null, string?]> = [
    ["Posts this epoch", epoch ? epoch.totalSubmissions : null],
    ["Creators this epoch", epoch ? epoch.activeCreators : null],
    ["Ranked creators", ranking ? ranking.ranked : null],
    ["Open campaigns", campaigns ? campaigns.length : null],
  ];
  return (
    <div data-fx="frame" className="relative overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold">{epoch ? `Epoch ${epoch.epochId}` : "Epoch"}</span>
          <span className="text-sm text-muted">{epoch ? `Closes ${dateShort(epoch.endsAt)}, ${timeLeft(epoch.endsAt)}` : ""}</span>
        </div>
        <TextLink href="/leaderboard">Full leaderboard</TextLink>
      </div>
      <dl data-fx="cols" className="grid grid-cols-2 border-b border-line md:grid-cols-4">
        {figs.map(([k, v], i) => (
          <div key={k} className={cx("px-5 py-5", "border-line", i % 2 === 1 && "border-l", i >= 2 && "max-md:border-t md:border-l")}>
            <dt className="label">{k}</dt>
            <dd className="mt-2 text-4xl font-semibold tracking-[-0.045em] sm:text-5xl">{v === null ? <span className="num text-faint">0</span> : <NumberTicker value={v} format={(n) => num(Math.round(n))} />}</dd>
          </div>
        ))}
      </dl>
      {!ranking ? (
        <Skeleton className="m-5 h-48" />
      ) : !top.length ? (
        <div className="px-5 py-12 text-center text-sm text-muted">Nobody is ranked yet. The first scored post on X enters the leaderboard at the next sync.</div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr data-fx="cols" className="text-left">
              <th className="label w-12 py-2.5 pl-5 font-medium">#</th>
              <th className="label py-2.5 font-medium">Creator</th>
              <th className="label hidden py-2.5 font-medium sm:table-cell">Tier</th>
              <th className="label hidden w-56 py-2.5 font-medium md:table-cell">Mindshare</th>
              <th className="label py-2.5 pr-5 text-right font-medium">Points</th>
            </tr>
          </thead>
          <tbody data-fx="rows">
            {top.map((e) => (
              <tr key={e.address} className="fx-row border-t border-line">
                <td className="num py-3.5 pl-5 text-muted">{e.rank}</td>
                <td className="py-3.5">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Avatar seed={e.address} label={who(e)} src={mediaSrc(e.avatarUrl)} size={26} />
                    <Link href={profileHref(e)} className="truncate font-medium hover:underline">{who(e)}</Link>
                  </span>
                </td>
                <td className="hidden py-3.5 sm:table-cell">
                  <TierChip tier={e.tier} name={e.tierName} />
                </td>
                <td className="hidden py-3.5 md:table-cell">
                  <span className="flex items-center gap-3">
                    <span className="h-1.5 w-28 overflow-hidden rounded-[2px] bg-sunken">
                      <span data-fx="bar" className="block h-full rounded-[2px] bg-ink" style={{ width: `${(e.mindshareBps / maxShare) * 100}%` }} />
                    </span>
                    <span className="num text-muted">{pct(e.mindshareBps)}</span>
                  </span>
                </td>
                <td className="py-3.5 pr-5 text-right text-base font-semibold">
                  <NumberTicker value={e.totalPoints} format={(n) => num(n, 1)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Trace />
    </div>
  );
}

const GATES = [
  ["About Rialo", "About Rialo, not a passing mention."],
  ["Accurate", "Claims check out against the docs."],
  ["Follows the rules", "The brief and X's rules are kept."],
  ["Original", "Not a copy, by you or anyone."],
] as const;

/** How one post becomes points: the real pipeline, left to right, each step with its rule from the scoring code. */
function HowScoring() {
  const ladder = [...TIERS].filter((t) => t.id > 0).reverse();
  const msw = SMART_ENGAGEMENT.mindshareWeight;
  const steps: Array<{ k: string; fig: ReactNode; body: ReactNode }> = [
    {
      k: "Gates",
      fig: "4 of 4",
      body: (
        <ul className="space-y-2">
          {GATES.map(([g, d]) => (
            <li key={g}>
              <span className="font-medium">{g}.</span> <span className="text-muted">{d}</span>
            </li>
          ))}
        </ul>
      ),
    },
    {
      k: "Judges",
      fig: "3",
      body: (
        <p className="text-muted">
          Three AI judges score the post and the median counts. Two more join when the first three are more than <span className="num text-ink">{SCORING.escalationSpread}</span> points apart.
        </p>
      ),
    },
    {
      k: "Quality",
      fig: "0 to 5",
      body: (
        <ul className="space-y-2.5">
          {(
            [
              ["Accuracy", W.tq],
              ["Depth", W.ep],
              ["Original media", W.me],
            ] as const
          ).map(([q, v]) => (
            <li key={q}>
              <div className="flex justify-between">
                <span className="text-muted">{q}</span>
                <span className="num">{weight(v)}</span>
              </div>
              <div className="mt-1 h-1 rounded-[1px] bg-sunken">
                <div data-fx="bar" className="h-full rounded-[1px] bg-ink" style={{ width: `${v * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ),
    },
    {
      k: "Engagement",
      fig: weight(SCORING.submissionMix.eng),
      body: (
        <p className="text-muted">
          Of each post&apos;s score, on a log scale so a small account with a good post can compete. Mindshare then splits <span className="num text-ink">{weight(1 - msw)}</span> points and <span className="num text-ink">{weight(msw)}</span> replies and quotes from ranked creators.
        </p>
      ),
    },
    {
      k: "Tier",
      fig: `Top ${TIERS[TOP_TIER]!.topPct}%`,
      body: (
        <ul className="space-y-1.5">
          {ladder.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2">
              <TierChip tier={t.id} name={t.name} />
              <span className="num text-muted">{t.topPct === 100 ? "All" : `${t.topPct}%`}</span>
            </li>
          ))}
        </ul>
      ),
    },
  ];
  return (
    <section aria-labelledby="how">
      <div className="grid gap-4 border-b border-line pb-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
        <h2 id="how" className="text-3xl sm:text-[40px] sm:leading-[1.05]">
          From a post on X to a tier
        </h2>
        <p className="max-w-lg text-muted lg:justify-self-end">Every rule below is read from the scoring code. Your verdict comes back with the reason for each step and a tip for the next post.</p>
      </div>
      <ol data-fx="cols" className="grid border-b border-line sm:grid-cols-2 lg:grid-cols-5">
        {steps.map((st, i) => (
          <li key={st.k} className={cx("relative py-6 text-sm leading-relaxed lg:px-5", i > 0 && "border-t border-line lg:border-l lg:border-t-0", i === 0 && "lg:pl-0", i % 2 === 1 && "sm:border-l sm:pl-5 lg:pl-5", i === 2 && "sm:border-l-0 sm:pl-0 lg:border-l lg:pl-5", i === 1 && "sm:border-t-0")}>
            <div className="label">{st.k}</div>
            <div className="num mt-2 text-[32px] font-semibold leading-none tracking-[-0.045em]">{st.fig}</div>
            <div className="mt-5">{st.body}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The fee schedule, set like one: what happens, then the amount, aligned on the right. */
function Costs() {
  const w = useWallet();
  // Without a chain (how RialFi runs), $RLO is the in-app balance: earned by joining and checking in, spent to submit.
  const points = w.config?.rloMode !== "onchain";
  const B = RLO_BALANCE;
  const balanceRows: Array<[string, string, string, boolean?]> = [
    ["Sign in with X", `+${rlo(B.welcomeGrant)}`, "Your starting balance. Once per X account and once per wallet.", true],
    ["Daily check-in", `+${B.checkinRewardMin} to ${B.checkinRewardMax} $RLO`, "A random amount, once a day, with X signed in. Submitting a post counts as the day's check-in.", true],
    ["Each post you submit", rlo(B.submitFee), "Fee from your balance when the post goes to the judges. It is not refunded, pass or fail."],
    ["Duplicates, posts over the limit", "Nothing", `Caught before any judge runs. The limit is ${SCORING.quotas.dailyMax} posts a day, ${SCORING.quotas.weeklyMax} a week.`],
    ["Appealing a score", rlo(RLO_CONFIG.disputeBond), "Bond. Five judges look again; if they agree with you, it comes back with a bonus of up to 50%."],
  ];
  const chainRows: Array<[string, string, string, boolean?]> = [
    ["Your first post", "Free", "Every new account gets one free submission.", true],
    ["Each post after that", rlo(deposit), `Deposit. ${rlo(refund)} comes back if the post passes all four gates; if it fails, half is burned and half goes to the appeal pool.`],
    ["On a day you check in", rlo(boostedDeposit), `Deposit with the check-in discount. Checking in stakes ${rlo(RLO_CONFIG.checkinStake)}, returned after 7 days in a row.`],
    ["Duplicates, posts over the limit", "Nothing", `Caught before any judge runs. The limit is ${SCORING.quotas.dailyMax} posts a day, ${SCORING.quotas.weeklyMax} a week.`],
    ["Appealing a score", rlo(RLO_CONFIG.disputeBond), "Bond. Five judges look again; if they agree with you, it comes back with a bonus of up to 50%."],
  ];
  const rows = points ? balanceRows : chainRows;
  return (
    <section aria-labelledby="costs" className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div>
        <h2 id="costs" className="text-3xl sm:text-[40px] sm:leading-[1.05]">
          What it costs
        </h2>
        <p className="mt-4 max-w-sm leading-relaxed text-muted">
          {points
            ? "$RLO is a balance inside RialFi. You earn it by joining and checking in, and spend it to submit, so every post costs its author something. Nothing is charged until the automatic checks pass."
            : "The deposit keeps spam out. A post that passes gets most of it back, and nothing is charged until the automatic checks pass."}
        </p>
      </div>
      <table className="w-full border-t border-ink text-sm">
        <tbody data-fx="rows">
          {rows.map(([k, cost, d, free]) => (
            <tr key={k} className="fx-row border-b border-line align-baseline">
              <td className="py-4 pr-4">
                <div className="font-medium">{k}</div>
                <div className="mt-1 max-w-md text-[13px] leading-relaxed text-muted">{d}</div>
              </td>
              <td className={cx("num whitespace-nowrap py-4 text-right text-base font-semibold", free && "text-teal")}>{cost}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Landing({ campaigns }: { campaigns: C[] | null }) {
  const [open, setOpen] = useState(false);
  const epoch = useApi<EpochNow>("/v1/epochs/current").data;
  const ranking = useApi<Ranking>("/v1/ranking?limit=5").data;
  return (
    <div className="space-y-24 sm:space-y-32">
      <Opening epoch={epoch} ranking={ranking} onConnect={() => setOpen(true)} />

      <section id="after-intro" aria-label="This epoch" className="scroll-mt-24">
        <EpochBoard ranking={ranking} epoch={epoch} campaigns={campaigns} />
      </section>

      <HowScoring />

      <Costs />

      <section aria-labelledby="open-campaigns">
        <div className="mb-6 flex items-end justify-between gap-4">
          <h2 id="open-campaigns" className="text-3xl sm:text-[40px] sm:leading-[1.05]">
            Open campaigns
          </h2>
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
    { t: "Sign in with X", done: me.xAuthorized, href: null, cta: "Connect X" },
    { t: "Submit your first post", done: me.onboarding.firstSubmission, href: "/submit", cta: me.rlo.mode === "onchain" ? "Submit, free" : "Submit a post" },
  ];
  const next = steps.find((s) => !s.done);
  return (
    <Card>
      <PanelHead title="Getting started">
        {steps.filter((s) => s.done).length} of 3 done
      </PanelHead>
      <ol data-fx="seq" className="mt-4 grid gap-3 sm:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.t} className="flex items-center gap-3 text-sm">
            <span className={cx("num grid size-6 shrink-0 place-items-center rounded-[6px] text-xs", s.done ? "bg-teal text-white dark:text-canvas" : s === next ? "ring-2 ring-inset ring-ink text-ink" : "text-muted ring-1 ring-inset ring-line-strong")}>
              {s.done ? <span aria-label="done">✓</span> : i + 1}
            </span>
            <span className={cx(s.done && "text-muted line-through decoration-line-strong")}>{s.t}</span>
            {s === next && s.cta && (s.href ? (
              <Link href={s.href} className="ml-auto whitespace-nowrap font-medium underline decoration-line-strong underline-offset-4 hover:decoration-ink sm:ml-0">
                {s.cta} →
              </Link>
            ) : (
              <button onClick={() => setXOpen(true)} className="ml-auto whitespace-nowrap font-medium underline decoration-line-strong underline-offset-4 hover:decoration-ink sm:ml-0">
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
        <div className="flex items-center gap-4">
          <Avatar seed={me.address} label={me.identities.find((i) => i.platform === "x_manual")?.handle ?? me.displayName ?? "R"} src={mediaSrc(me.avatarUrl)} size={52} />
          <div>
            <p className="label">{today}</p>
            <h1 data-fx="title" className="mt-0.5 text-3xl sm:text-[44px]">{me.displayName ? `Today, ${me.displayName}` : "Today"}</h1>
          </div>
        </div>
        <ButtonLink href="/submit" size="lg" arrow>
          Submit a post
        </ButtonLink>
      </div>

      {!onboardingDone && <GettingStarted me={me} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card>
            <div>
            <div className="grid grid-cols-3 gap-4">
              <Metric
                label="Rank"
                value={me.ranking.rank > 0 ? <NumberTicker value={me.ranking.rank} format={(n) => `#${num(Math.max(1, Math.round(n)))}`} /> : "None"}
                text={me.ranking.rank === 0}
                hint={me.ranking.rank > 0 ? `of ${num(me.ranking.ranked)} by total points` : me.ranking.totalPoints > 0 ? "Ranked at the next sync" : "No scored post yet"}
              />
              <Metric label="Tier" value={me.tierName} text hint={me.tier > 0 ? `${num(me.ranking.totalPoints, 1)} points in total` : me.onboarding.identityLinked ? "Set by your rank" : "Link X to start"} />
              <Metric label="Streak" value={<NumberTicker value={me.checkin.currentStreak} />} unit={me.checkin.currentStreak === 1 ? "day" : "days"} hint={me.checkin.checkedInToday ? "Checked in today" : "Not checked in yet"} />
            </div>
            <div className="mt-6 border-t border-line pt-5">
              <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
                <span>{me.ranking.next.nextName ? <>Next tier: <b>{me.ranking.next.nextName}</b></> : <b>Top tier</b>}</span>
                <TextLink href="/leaderboard">Leaderboard</TextLink>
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
