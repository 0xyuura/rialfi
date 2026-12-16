"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { SCORING, TIERS } from "@rialfi/core/client";
import { useApi } from "@/lib/use-api";
import type { CampaignCard } from "@/lib/api";
import { DIFFICULTY, PLATFORM_NAME, dateShort, num, pct, shortAddr, weight } from "@/lib/format";
import { useWallet } from "@/lib/wallet";
import { Markdown } from "@/components/markdown";
import { Badge, ButtonLink, Card, Empty, Notice, PanelHead, Skeleton, Tabs } from "@/components/ui";

interface Detail extends CampaignCard {
  briefMarkdown: string;
  knowledgeBase: string;
  knowledgeBaseCid: string;
  checklist: string[];
  examplePost: string | null;
  gate: { gate_id: string; name: string; min_tier: number; min_rep_score: number; max_claims: number | null; claimed_count: number } | null;
}
interface Row {
  rank: number;
  address: string;
  displayName: string | null;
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
        About Rialo, accurate, follows the rules, original. Each judge rates them 0, 1 or 2. A 0 on any gate means no points. Passing all four at 2 multiplies the score by <span className="tabular-nums">{1 + SCORING.gateBeta}</span>.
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
    d: <>Three different AI models score the post separately and the median counts. If they disagree by more than {SCORING.escalationSpread} points, two more models score it.</>,
  },
];

function Facts({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:flex sm:flex-wrap">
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
  const [tab, setTab] = useState<"brief" | "rubric" | "rank">("brief");

  if (error) return <Notice tone="red" title="Campaign not found">{error}</Notice>;
  if (!c) return <Skeleton className="h-96" />;
  const diff = DIFFICULTY[c.difficulty] ?? DIFFICULTY.beginner!;
  const locked = (w.me?.tier ?? 0) < c.minTier;

  return (
    <div className="space-y-8">
      <div>
        <Link href="/campaigns" className="text-sm text-muted hover:text-ink">
          ← Campaigns
        </Link>
        <div className="mt-3 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-3xl">
            <h1 className="fx-rise text-4xl leading-[1.05] sm:text-5xl">{c.title}</h1>
            <div className="mt-5">
              <Facts
                items={[
                  ["Level", <Badge key="d" tone={diff.tone}>{diff.label}</Badge>],
                  ["Open to", c.minTier > 0 ? `${tierName(c.minTier)} and up` : "Everyone"],
                  ["Counts toward", c.benefitLabel],
                  ["Platforms", c.allowedPlatforms.map((p) => PLATFORM_NAME[p] ?? p).join(", ")],
                  ["Ends", dateShort(c.endsAt)],
                  ["Creators", <span key="p" className="tabular-nums">{c.participants}</span>],
                ]}
              />
            </div>
          </div>
          {locked ? (
            <Notice tone="amber" title={`Opens at ${tierName(c.minTier)}`} className="md:max-w-xs">
              Tiers follow the points ranking. Score posts in a beginner campaign to climb it.
            </Notice>
          ) : (
            <ButtonLink href={`/submit?campaign=${c.slug}`} size="lg" arrow className="shrink-0">
              Submit a post
            </ButtonLink>
          )}
        </div>
      </div>

      <div>
        <Tabs
          tabs={[
            { id: "brief", label: "Brief" },
            { id: "rubric", label: "How it is scored" },
            { id: "rank", label: "Leaderboard" },
          ]}
          value={tab}
          onChange={setTab}
        />

        <div className="pt-6">
          {tab === "brief" && (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <Card>
                <Markdown source={c.briefMarkdown} />
              </Card>
              <div className="space-y-6">
                <Card>
                  <PanelHead title="How to take part" />
                  <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm marker:text-muted">
                    <li>Write the post on X and mention @RialoHQ.</li>
                    <li>Copy the link to the post.</li>
                    <li>
                      Paste it in{" "}
                      <Link href={`/submit?campaign=${c.slug}`} className="font-medium underline decoration-line-strong underline-offset-4 hover:decoration-ink">
                        Submit
                      </Link>
                      . Automatic checks run before anything is charged.
                    </li>
                  </ol>
                </Card>
                {c.gate && (
                  <Card>
                    <PanelHead title={c.gate.name}>Partner access this campaign counts toward.</PanelHead>
                    <p className="mt-3 text-sm">
                      Needs {tierName(c.gate.min_tier)} tier or higher{c.gate.min_rep_score > 0 && <> and a reputation score of <span className="tabular-nums">{c.gate.min_rep_score}</span></>}.
                      {c.gate.max_claims !== null && (
                        <>
                          {" "}
                          <span className="tabular-nums">{c.gate.max_claims - c.gate.claimed_count}</span> of <span className="tabular-nums">{c.gate.max_claims}</span> spots left.
                        </>
                      )}
                    </p>
                    <p className="mt-2 text-[13px] text-muted">Claim it from your Passport once an epoch with your score is final.</p>
                  </Card>
                )}
              </div>
            </div>
          )}

          {tab === "rubric" && (
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <PanelHead title="Before you post" />
                <ul className="mt-3 space-y-2 text-sm">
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
                <dl className="mt-3 divide-y divide-line">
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
                    <tr className="border-b border-line">
                      <th className="w-14 px-5 py-2.5 font-medium">Rank</th>
                      <th className="px-5 py-2.5 font-medium">Creator</th>
                      <th className="px-5 py-2.5 text-right font-medium">Points</th>
                      <th className="hidden px-5 py-2.5 text-right font-medium sm:table-cell">Share of points</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {board.data.map((r) => (
                      <tr key={r.address} className={r.address === w.address ? "bg-teal-soft/50" : undefined}>
                        <td className="num px-5 py-3 text-muted">{r.rank}</td>
                        <td className="px-5 py-3">
                          <span className="font-semibold">{r.displayName ?? <span className="num font-normal">{shortAddr(r.address)}</span>}</span>
                          {r.address === w.address && <span className="ml-2 text-xs text-muted">you</span>}
                          <span className="ml-2 text-xs text-muted">{tierName(r.tier)}</span>
                        </td>
                        <td className="num px-5 py-3 text-right">{num(r.points, 1)}</td>
                        <td className="num hidden px-5 py-3 text-right sm:table-cell">{pct(r.mindshareBps)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="px-6">
                  <Empty title="No passing posts yet">The leaderboard counts each creator&apos;s best {SCORING.topK} posts in the current epoch.</Empty>
                </div>
              )}
              {board.data && board.data.length > 0 && <p className="border-t border-line px-5 py-3 text-xs text-muted">Counts each creator&apos;s best {SCORING.topK} posts in the current epoch.</p>}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
