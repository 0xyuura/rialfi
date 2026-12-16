"use client";

import { useState } from "react";
import { TIERS } from "@rialfi/core/client";
import { useApi } from "@/lib/use-api";
import type { CampaignCard as C } from "@/lib/api";
import { CampaignGrid } from "@/components/campaign-card";
import { Empty, Notice, Segmented } from "@/components/ui";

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
  return (
    <div className="space-y-8">
      <header className="fx-rise max-w-2xl">
        <h1 className="text-4xl sm:text-5xl">Campaigns</h1>
        <p className="mt-3 text-lg leading-relaxed text-muted">Each campaign is a Rialo topic a partner wants explained well. Write the post on your own X account, then paste its link in Submit. Scored posts raise your rank and tier, and some campaigns count toward a partner&apos;s access list.</p>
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
