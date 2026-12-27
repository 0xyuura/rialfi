"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SCORING, TIERS, type PostNeeds as Needs } from "@rialfi/core/client";
import { useApi } from "@/lib/use-api";
import type { CampaignCard } from "@/lib/api";
import { DIFFICULTY, PLATFORM_NAME, dateShort, num, pct, weight } from "@/lib/format";
import { useWallet } from "@/lib/wallet";
import { Markdown } from "@/components/markdown";
import { Badge, Button, Card, Empty, Notice, PanelHead, Skeleton, Tabs, cx } from "@/components/ui";
import { SubmitFlow } from "@/components/submit-flow";
import { NumberTicker } from "@/components/fx";
import { CampaignBanner } from "@/components/campaign-banner";
import { CampaignCover } from "@/components/campaign-cover";
import { RialoMark } from "@/components/rialo-mark";
import { PostNeeds } from "@/components/post-needs";

interface Detail extends CampaignCard {
  briefMarkdown: string;
  knowledgeBase: string;
  knowledgeBaseCid: string;
  checklist: string[];
  examplePost: string | null;
  startsAt: string;
  keyPoints?: string[];
  mustMention?: string[];
  avoid?: string[];
  postNeeds?: Needs;
  gate: { gate_id: string; name: string; min_tier: number; min_rep_score: number; max_claims: number | null; claimed_count: number } | null;
}
interface Row {
  rank: number;
  address: string;
  displayName: string | null;
  xHandle: string;
  tier: number;
  points: number;
  mindshareBps: number;
  posts: number;
}

const tierName = (t: number) => TIERS[t]?.name ?? `Tier ${t}`;
const W = SCORING.qualWeights;

/** The rubric as the scoring code applies it. Every figure comes from @rialfi/core. */
const RUBRIC: Array<{ t: string; d: ReactNode }> = [
  {
    t: "Four gates",
    d: (
      <>
        About Rialo, accurate, follows the rules, original. Each judge rates them 0, 1 or 2. A 0 on any gate means no points. Passing all four at 2 multiplies the score by <span className="num">{1 + SCORING.gateBeta}</span>.
      </>
    ),
  },
  {
    t: "Quality",
    d: (
      <>
        Depth {weight(W.ep)}, technical accuracy {weight(W.tq)}, original media {weight(W.me)}. Media means a screenshot, diagram or demo you made. Quality is {weight(SCORING.submissionMix.qual)} of a post&apos;s points.
      </>
    ),
  },
  {
    t: "Engagement",
    d: <>The other {weight(SCORING.submissionMix.eng)}. Reposts, likes and thoughtful replies are counted on a log scale, so a good post from a small account can still compete.</>,
  },
  {
    t: "Judges",
    d: <>In live mode, three different AI models score the post separately and the median counts. If they disagree by more than {SCORING.escalationSpread} points, two more models score it.</>,
  },
];

function Facts({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl data-fx="seq" className="grid grid-cols-2 gap-x-8 gap-y-3 sm:flex sm:flex-wrap">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="mt-0.5 text-sm font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function CampaignDetail() {
  const { slug } = useParams<{ slug: string }>();
  const w = useWallet();
  const { data: c, error } = useApi<Detail>(`/v1/campaigns/${slug}`);
  const board = useApi<Row[]>(`/v1/campaigns/${slug}/leaderboard`);
  const [tab, setTab] = useState<"brief" | "rubric" | "rank" | "submit">("brief");
  const tabsRef = useRef<HTMLDivElement>(null);
  // /campaigns/<slug>#submit opens the submit tab (links from the home page and old /submit links).
  useEffect(() => {
    if (window.location.hash === "#submit") setTab("submit");
  }, []);
  const paused = w.config?.panelMode === "unavailable";
  const openDraft = () => {
    setTab("brief");
    window.history.replaceState(null, "", "#draft-check");
    requestAnimationFrame(() => {
      const field = document.getElementById("draft-check");
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: "center" });
    });
  };
  const openSubmit = () => {
    setTab("submit");
    window.history.replaceState(null, "", "#submit");
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  if (error)
    return (
      <Notice tone="red" title={/not found|404/i.test(error) ? "Campaign not found" : "Could not load this campaign"}>
        {error}
      </Notice>
    );
  if (!c) return <Skeleton className="h-96" />;
  const diff = DIFFICULTY[c.difficulty] ?? DIFFICULTY.beginner!;
  const locked = (w.me?.tier ?? 0) < c.minTier;
  // The rotation archives a campaign once it closes; its link keeps working, without the way in.
  const closed = c.status !== "active" || Date.parse(c.endsAt) <= Date.now();

  return (
    <div className="space-y-8">
      <div>
        <Link href="/campaigns" className="text-sm text-muted hover:text-ink">
          ← Campaigns
        </Link>
        <div data-fx="reveal" className="relative mt-3 aspect-[25/6] overflow-hidden rounded-[var(--radius-panel)] border border-line bg-[#010101] max-sm:aspect-[25/9]">
          <CampaignBanner slug={c.topic ?? c.slug} title={c.title} className="size-full" />
        </div>
        <div className="mt-6 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-3xl">
            <p className="mb-3 flex items-center gap-2 text-sm text-muted">
              <RialoMark className="size-6" />
              Rialo ecosystem campaign
            </p>
            <h1 data-fx="title" className="text-4xl leading-[1.05] sm:text-5xl">{c.title}</h1>
            <div className="mt-5">
              <Facts
                items={[
                  ["Level", <Badge key="d" tone={diff.tone}>{diff.label}</Badge>],
                  ["Open to", c.minTier > 0 ? `${tierName(c.minTier)} and up` : "Everyone"],
                  ["Counts toward", c.benefitLabel],
                  ["Platforms", c.allowedPlatforms.map((p) => PLATFORM_NAME[p] ?? p).join(", ")],
                  ...(c.status === "draft" ? [] : [[closed ? "Ended" : "Ends", dateShort(c.endsAt)] as [string, string]]),
                  ["Creators", <span key="p" className="num">{c.participants}</span>],
                ]}
              />
            </div>
          </div>
          {c.status === "draft" ? (
            <Notice title="Not open yet" className="md:max-w-xs">
              This topic is waiting in line. It opens as soon as one of the six running campaigns closes.{" "}
              <Link href="/campaigns" className="font-medium text-ink underline underline-offset-2">
                See the open ones
              </Link>
              .
            </Notice>
          ) : closed ? (
            <Notice title={`Closed on ${dateShort(c.endsAt)}`} className="md:max-w-xs">
              Posts scored here still count toward your points. A new campaign opened in its place:{" "}
              <Link href="/campaigns" className="font-medium text-ink underline underline-offset-2">
                see the open ones
              </Link>
              .
            </Notice>
          ) : locked ? (
            <Notice tone="amber" title={`Opens at ${tierName(c.minTier)}`} className="md:max-w-xs">
              Tiers follow the leaderboard. Score posts in a beginner campaign to climb it.
            </Notice>
          ) : (
            <Button onClick={paused ? openDraft : openSubmit} size="lg" arrow className="shrink-0">
              {paused ? "Check draft for free" : "Submit a post"}
            </Button>
          )}
        </div>
      </div>

      <div ref={tabsRef} className="scroll-mt-20">
        <Tabs
          tabs={[
            { id: "brief", label: "Brief" },
            { id: "rubric", label: "How it is scored" },
            { id: "rank", label: "Leaderboard" },
            ...(locked || closed ? [] : [{ id: "submit" as const, label: "Submit a post" }]),
          ]}
          value={tab}
          onChange={setTab}
        />

        <div className="pt-6">
          {tab === "brief" && (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <div className="min-w-0 space-y-6">
                {/* The idea drawn out: the same picture a good post would explain. */}
                <CampaignCover slug={c.topic ?? c.slug} title={c.title} />
                <Card>
                  <Markdown source={c.briefMarkdown} />
                </Card>
                <BriefParts c={c} />
              </div>
              <div className="space-y-6">
                <PostNeeds key={c.slug} topic={c.topic ?? c.slug} knowledge={c.knowledgeBase || c.briefMarkdown} example={c.examplePost} needs={c.postNeeds ?? { mention: c.mustMention ?? [] }} avoid={c.avoid} />
                <Card>
                  <PanelHead title="How to take part" />
                  {paused ? <p className="mt-3 text-sm">Live AI scoring is paused. Check your draft here for free or <Link className="underline" href="/contribute">submit proof of contribution</Link>.</p> : <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm marker:text-muted">
                    <li>Write the post on X with everything under Your post needs, and check the draft there.</li>
                    <li>Copy the link to the post.</li>
                    <li>
                      Paste it in{" "}
                      {locked ? (
                        "Submit a post"
                      ) : (
                        <button onClick={openSubmit} className="font-medium underline decoration-line-strong underline-offset-4 hover:decoration-ink">
                          Submit a post
                        </button>
                      )}
                      . Automatic checks run before anything is charged.
                    </li>
                  </ol>}
                </Card>
                {c.gate && (
                  <Card>
                    <PanelHead title={c.gate.name}>Partner access this campaign counts toward.</PanelHead>
                    <p className="mt-3 text-sm">
                      Needs {tierName(c.gate.min_tier)} tier or higher{c.gate.min_rep_score > 0 && <> and a reputation score of <span className="num">{c.gate.min_rep_score}</span></>}.
                      {c.gate.max_claims !== null && (
                        <>
                          {" "}
                          <span className="num">{c.gate.max_claims - c.gate.claimed_count}</span> of <span className="num">{c.gate.max_claims}</span> spots left.
                        </>
                      )}
                    </p>
                    <p className="mt-2 text-[13px] text-muted">
                      Claim it in{" "}
                      <Link href="/rewards#access" className="underline">
                        Rewards
                      </Link>{" "}
                      once a final standings snapshot shows your tier.
                    </p>
                  </Card>
                )}
              </div>
            </div>
          )}

          {tab === "submit" && !locked && !closed && (paused ? (
            <Card><PanelHead title="AI scoring is paused">Check your text privately with the free heuristic score. Paid submissions are closed.</PanelHead>
              <Button className="mt-4" onClick={openDraft}>Check draft for free</Button>
            </Card>
          ) : <SubmitFlow campaign={{ slug: c.slug, title: c.title, mustMention: c.mustMention, postNeeds: c.postNeeds }} />)}

          {tab === "rubric" && (
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <PanelHead title="Before you post" />
                <ul data-fx="rows" className="mt-3 space-y-2 text-sm">
                  {c.checklist.map((x) => (
                    <li key={x} className="flex gap-2.5">
                      <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-ink/60" aria-hidden />
                      {x}
                    </li>
                  ))}
                </ul>
                {c.examplePost && (
                  <figure className="mt-6">
                    <figcaption className="text-sm font-semibold">A post that would score well</figcaption>
                    <blockquote className="mt-2 border-l-2 border-teal pl-4 text-sm leading-relaxed text-ink/85">{c.examplePost}</blockquote>
                  </figure>
                )}
              </Card>
              <Card>
                <PanelHead title="How the judges score" />
                <dl data-fx="rows" className="mt-3 divide-y divide-line">
                  {RUBRIC.map((r) => (
                    <div key={r.t} className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-4">
                      <dt className="text-sm font-semibold">{r.t}</dt>
                      <dd className="text-sm text-muted">{r.d}</dd>
                    </div>
                  ))}
                </dl>
                <details className="mt-5 rounded-[var(--radius-control)] bg-sunken px-4 py-3 text-sm">
                  <summary className="cursor-pointer font-semibold">What the judges check facts against</summary>
                  <p className="mt-2 whitespace-pre-line text-[13px] leading-relaxed text-muted">{c.knowledgeBase}</p>
                  <p className="num mt-2 break-all text-xs text-faint">{c.knowledgeBaseCid}</p>
                </details>
              </Card>
            </div>
          )}

          {tab === "rank" && (
            <Card className="overflow-hidden p-0 sm:p-0">
              {board.data && board.data.length ? (
                <table className="w-full text-left text-sm">
                  <thead className="bg-sunken/60 text-xs text-muted">
                    <tr data-fx="cols" className="border-b border-line">
                      <th className="w-14 px-5 py-2.5 font-medium">Rank</th>
                      <th className="px-5 py-2.5 font-medium">Creator</th>
                      <th className="px-5 py-2.5 text-right font-medium">Points</th>
                      <th className="hidden px-5 py-2.5 text-right font-medium sm:table-cell">Share of points</th>
                    </tr>
                  </thead>
                  <tbody data-fx="rows" className="divide-y divide-line">
                    {board.data.map((r) => (
                      <tr key={r.address} className={cx("fx-row", r.address === w.address && "bg-teal-soft/50")}>
                        <td className="num px-5 py-3 text-muted">{r.rank}</td>
                        <td className="px-5 py-3">
                          <Link href={`/u/${r.xHandle}`} className="font-semibold hover:underline">
                            {r.displayName ?? `@${r.xHandle}`}
                          </Link>
                          {r.displayName && <span className="ml-2 text-xs text-muted">@{r.xHandle}</span>}
                          {r.address === w.address && <span className="ml-2 text-xs text-muted">you</span>}
                          <span className="ml-2 text-xs text-muted">{tierName(r.tier)}</span>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <NumberTicker value={r.points} format={(n) => num(n, 1)} />
                        </td>
                        <td className="num hidden px-5 py-3 text-right sm:table-cell">{pct(r.mindshareBps)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="px-6">
                  <Empty title="No one on this board yet">Creators appear here once they have signed in with X and have a passing post. It counts each creator&apos;s best {SCORING.topK} posts in this campaign.</Empty>
                </div>
              )}
              {board.data && board.data.length > 0 && <p className="border-t border-line px-5 py-3 text-xs text-muted">Counts each creator&apos;s best {SCORING.topK} posts in this campaign.</p>}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/** The brief in parts: what the judges check, written the same way for the creator. */
function BriefParts({ c }: { c: Detail }) {
  const groups: Array<{ title: string; items: string[]; hint: string }> = [
    { title: "Points to make", items: c.keyPoints ?? [], hint: "The judges read the post against these." },
  ].filter((g) => g.items.length > 0);
  return (
    <Card>
      <PanelHead title="The brief, point by point">The same rules are given to every AI judge.</PanelHead>
      <dl data-fx="rows" className="mt-4 divide-y divide-line">
        {groups.map((g) => (
          <div key={g.title} className="grid gap-2 py-4 first:pt-0 last:pb-0 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6">
            <dt>
              <span className="label">{g.title}</span>
              <span className="mt-1 block text-xs text-muted">{g.hint}</span>
            </dt>
            <dd>
              {g.title === "Must mention" ? (
                <div className="flex flex-wrap gap-2">
                  {g.items.map((x) => (
                    <span key={x} className="code rounded-[4px] bg-sunken px-2 py-1 text-[13px]">
                      {x}
                    </span>
                  ))}
                </div>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {g.items.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        ))}
        <div className="grid gap-2 py-4 last:pb-0 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6">
          <dt className="label">Posting window</dt>
          <dd className="num text-sm">
            {c.startsAt ? <>{dateShort(c.startsAt)} to {dateShort(c.endsAt)}</> : <>Until {dateShort(c.endsAt)}</>}
          </dd>
        </div>
      </dl>
    </Card>
  );
}
