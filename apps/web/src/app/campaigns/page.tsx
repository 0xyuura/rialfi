"use client";

import { useState } from "react";
import { TIERS } from "@rialfi/core/client";
import { useApi } from "@/lib/use-api";
import type { CampaignCard as C } from "@/lib/api";
import { NumberTicker } from "@/components/fx";
import { CampaignGrid } from "@/components/campaign-card";
import { Empty, Notice, Segmented } from "@/components/ui";
import { num } from "@/lib/format";

const FILTERS = [
  { id: "all", label: "All", fn: (_: C) => true },
  { id: "beginner", label: "For beginners", fn: (c: C) => c.difficulty === "beginner" },
  { id: "open", label: "Open to every tier", fn: (c: C) => c.minTier === 0 },
  { id: "tier3", label: `${TIERS[3].name} and up`, fn: (c: C) => c.minTier >= 3 },
] as const;
type FilterId = (typeof FILTERS)[number]["id"];

export default function Campaigns() {
  const { data, error, loading } = useApi<C[]>("/v1/campaigns");
  const [f, setF] = useState<FilterId>("all");
  const list = (data ?? []).filter(FILTERS.find((x) => x.id === f)!.fn);
  const all = data ?? [];
  const sum = (k: "validSubmissions" | "participants") => all.reduce((n, c) => n + c[k], 0);
  return (
    <div className="space-y-8">
      <header className="grid gap-8 border-b border-line pb-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="max-w-2xl">
          <h1 data-fx="title" className="text-4xl sm:text-[52px] sm:leading-[1.02]">Campaigns</h1>
          <p className="mt-4 leading-relaxed text-muted">
            Each campaign is a Rialo topic a partner wants explained well. Six run at a time, each closing on its own day within two weeks, and a new topic opens as soon as one closes. Write the post on your own X account, then submit its link from the campaign page.
          </p>
        </div>
        <dl data-fx="cols" className="grid grid-cols-3 gap-8">
          {(
            [
              ["Open", data ? all.length : null],
              ["Valid posts", data ? sum("validSubmissions") : null],
              ["Creators", data ? sum("participants") : null],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt className="label">{k}</dt>
              <dd className="mt-1.5 text-4xl font-semibold tracking-[-0.04em]">{v === null ? <span className="num text-faint">0</span> : <NumberTicker value={v} format={(n) => num(n)} />}</dd>
            </div>
          ))}
        </dl>
      </header>
      <Segmented label="Filter campaigns" options={FILTERS} value={f} onChange={setF} />
      {error && <Notice tone="red">{error}</Notice>}
      {loading || list.length ? (
        <CampaignGrid items={data ? list : null} loading={loading} />
      ) : (
        <Empty title="No campaigns match this filter">Partners add campaigns over time. Try another filter.</Empty>
      )}
    </div>
  );
}
