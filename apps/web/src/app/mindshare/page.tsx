"use client";
import Link from "next/link";
import { useState } from "react";
import { Discovery, number, PanelStatus, ResponseState } from "@/components/discovery";
import { ButtonLink, Card, Empty, Segmented } from "@/components/ui";
import { useApi } from "@/lib/use-api";

type Stats = {
  until: string;
  posts: number;
  creators: number;
  points: number;
  leaders: { handle: string; points: number; posts: number; smart: number; share: number; change: number | null }[];
  topics: { title: string; slug: string; posts: number; points: number }[];
};
const ranges = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "all", label: "All time" },
];
export default function Mindshare() {
  const [range, setRange] = useState("7d");
  return (
    <Discovery
      title="Rialo mindshare"
      subtitle="See which creators and topics account for the most attention among verified posts on RialFi. This view covers RialFi submissions only."
    >
      <Segmented value={range} onChange={setRange} options={ranges} label="Time range" />
      <Report key={range} range={range} />
    </Discovery>
  );
}
function Report({ range }: { range: string }) {
  const state = useApi<Stats>("/v1/mindshare?window=" + range);
  const d = state.data;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-5">
        <ResponseState {...state} />
        {d && (
          <>
            <div className="overflow-hidden rounded-[18px] bg-[#010101] p-5 text-[#e8e3d5] sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#a9ddd3]">
                <span>RialFi activity</span>
                <time dateTime={d.until}>{new Date(d.until).toUTCString()}</time>
              </div>
              <dl className="mt-6 grid grid-cols-3 gap-3">
                {[
                  ["Creators", d.creators],
                  ["Posts", d.posts],
                  ["Points", d.points],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-[#c5c1b5] sm:text-sm">{label}</dt>
                    <dd className="mt-1 break-words text-2xl font-semibold sm:text-4xl">{number(Number(value))}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <Card>
              <div className="flex items-baseline justify-between">
                <h2 className="text-xl font-semibold">Creator share</h2>
                <span className="text-xs text-muted">Top 100</span>
              </div>
              {!d.leaders.length ? (
                <Empty
                  title="No qualifying posts in this period"
                  action={
                    <ButtonLink href="/campaigns" size="sm">
                      Find a campaign
                    </ButtonLink>
                  }
                >
                  Try a longer window. Simulated, disputed and unverified posts are excluded.
                </Empty>
              ) : (
                <ol className="mt-4 divide-y divide-line">
                  {d.leaders.map((r, i) => (
                    <li key={r.handle} className="py-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <Link className="truncate font-semibold hover:underline" href={"/u/" + encodeURIComponent(r.handle)}>
                          <span className="mr-3 text-faint">{i + 1}</span>@{r.handle}
                        </Link>
                        <span className="whitespace-nowrap text-sm font-semibold">
                          {number(r.share)}%{" "}
                          {r.change !== null && (
                            <span className={r.change >= 0 ? "text-teal" : "text-muted"}>
                              {" "}
                              {r.change > 0 ? "+" : ""}
                              {number(r.change)} pp
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="my-2 h-2 overflow-hidden rounded-full bg-sunken">
                        <div className="h-full rounded-full bg-teal" style={{ width: r.share + "%" }} />
                      </div>
                      <p className="text-xs text-muted">
                        {r.posts} posts · {number(r.points)} points · {number(r.smart)} smart engagement
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
            <Card>
              <h2 className="text-xl font-semibold">Topics by points</h2>
              {d.topics.length ? (
                d.topics.map((t) => (
                  <Link key={t.slug} className="mt-4 block border-t border-line pt-4 hover:text-teal" href={"/campaigns/" + t.slug}>
                    <span className="font-medium">{t.title}</span>
                    <div className="mt-1 text-sm text-muted">
                      {t.posts} posts · {number(t.points)} points
                    </div>
                  </Link>
                ))
              ) : (
                <p className="mt-3 text-sm text-muted">Topics appear when their first eligible post is scored.</p>
              )}
            </Card>
          </>
        )}
      </div>
      <aside className="space-y-5">
        <Card>
          <h2 className="text-xl font-semibold">How to read this</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            The scoring formula combines 70% points share with 30% weighted replies and quotes on those posts in this period. With no
            eligible interactions, points account for 100%.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Change is in percentage points (pp) against the preceding period of equal length. The leaderboard keeps its own all-time rank.
          </p>
          <Link href="/leaderboard" className="mt-4 inline-block text-sm font-semibold text-teal">
            View leaderboard →
          </Link>
        </Card>
        <PanelStatus />
      </aside>
    </div>
  );
}
