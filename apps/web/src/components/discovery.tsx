"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Button, Card, Notice, Skeleton, cx } from "./ui";
import { useWallet } from "@/lib/wallet";

const tabs = [
  ["Explore", "/explore"],
  ["Mindshare", "/mindshare"],
  ["Contribute", "/contribute"],
] as const;
export function Discovery({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const path = usePathname();
  return (
    <div className="space-y-7">
      <nav aria-label="Community" className="flex gap-5 border-b border-line text-sm font-medium sm:gap-8">
        {tabs.map(([label, url]) => (
          <Link
            key={url}
            href={url}
            aria-current={path === url ? "page" : undefined}
            className={cx("border-b-2 pb-3", path === url ? "border-teal text-ink" : "border-transparent text-muted hover:text-ink")}
          >
            {label}
          </Link>
        ))}
      </nav>
      <header>
        <h1 data-fx="title" className="text-[clamp(1.85rem,5vw,3.25rem)] font-semibold leading-[1.07]">
          {title}
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">{subtitle}</p>
      </header>
      {children}
    </div>
  );
}

export function ResponseState({ error, loading, reload }: { error: string | null; loading: boolean; reload: () => void }) {
  if (error)
    return (
      <Notice tone="red">
        {error}{" "}
        <Button size="sm" onClick={reload}>
          Retry
        </Button>
      </Notice>
    );
  return loading ? <Skeleton className="h-44" /> : null;
}

export function PanelStatus() {
  const { config } = useWallet();
  if (!config) return null;
  return (
    <Card>
      <p className="label">Scoring panel</p>
      <h2 className="mt-2 text-xl font-semibold">
        {config.panelMode === "live" ? "AI models configured" : config.panelMode === "heuristic" ? "Practice mode" : "Scoring paused"}
      </h2>
      {config.panelMode === "live" ? (
        <>
          <p className="my-3 text-sm text-muted">The median of three independent scores counts. Two more judges review disagreements.</p>
          <ol className="space-y-2">
            {config.panelModels.map((m, i) => (
              <li className="flex items-center justify-between gap-2 border-t border-line pt-2 text-sm" key={m.modelId}>
                <span className="break-all">{m.modelId}</span>
                <span className="shrink-0 text-xs text-muted">{i < 3 ? "Judge " + (i + 1) : "Review"}</span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="mt-3 text-sm text-muted">Only posts scored by the live panel appear in this dashboard.</p>
      )}
    </Card>
  );
}
export const number = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
