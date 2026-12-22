"use client";

import type { WalletRepKey, WalletReputation } from "@/lib/api";
import { num, timeUntil } from "@/lib/format";
import { NumberTicker } from "./fx";
import { Card, Notice, PanelHead, cx } from "./ui";

const LABEL: Record<WalletRepKey, string> = {
  ethTx: "Transactions on Ethereum",
  baseTx: "Transactions on Base",
  balance: "ETH held on both chains",
  ens: "Primary ENS name",
  bothChains: "Used on Ethereum and Base",
};

const boostText = (b: number) => `${b.toFixed(2)}×`;

/**
 * The wallet's on-chain score and the points boost it gives new posts. The boost ladder is the one bold element:
 * seven steps from 1.00× to 3.00×, the current one filled. Every reading comes from Ethereum and Base mainnet.
 */
export function WalletReputationCard({ w, mine }: { w: WalletReputation; mine: boolean }) {
  const scorePct = (w.score / w.maxScore) * 100;
  const refresh = new Date(w.nextRefreshAt);
  const localRefresh = refresh.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return (
    <Card>
      <PanelHead title="Wallet reputation">
        {mine ? "Your wallet's history on Ethereum and Base multiplies the points of every new post." : "This wallet's history on Ethereum and Base multiplies the points of its new posts."}
      </PanelHead>

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <div>
          <div className="flex items-end justify-between gap-4">
            <div>
              <div className="label">Points boost</div>
              <div className="num mt-1 text-[44px] font-semibold leading-none tracking-[-0.05em] sm:text-[56px]">
                <NumberTicker value={w.boost} format={(n) => boostText(n)} />
              </div>
            </div>
            <div className="text-right">
              <div className="label">Wallet score</div>
              <div className="num mt-1 text-xl font-semibold">
                {num(w.score)}
                <span className="text-sm font-normal text-muted"> / {num(w.maxScore)}</span>
              </div>
            </div>
          </div>

          <ol aria-label="Boost for each wallet score" className="mt-5 grid grid-cols-7 gap-1">
            {w.bands.map((b) => {
              const on = b.boost === w.boost;
              const passed = b.boost < w.boost;
              return (
                <li key={b.min} className="min-w-0" aria-current={on ? "step" : undefined}>
                  <div className={cx("h-8 rounded-[3px] border", on ? "border-ink bg-ink" : passed ? "border-line bg-sunken" : "border-dashed border-line")} />
                  <div className={cx("num mt-1.5 truncate text-center text-[12px]", on ? "font-semibold text-ink" : "text-muted")}>{boostText(b.boost)}</div>
                  <div className="num truncate text-center text-[11px] text-muted">{b.min}+</div>
                </li>
              );
            })}
          </ol>

          <p className="mt-4 text-sm text-muted">
            {!w.available
              ? "The score shows up after the first read of this wallet."
              : w.next
                ? `${num(w.next.min - w.score)} more points reach ${boostText(w.next.boost)}.`
                : "This wallet has the highest boost."}
            {w.extraPoints > 0 && ` The boost has added ${num(w.extraPoints, 1)} points to scored posts so far.`}
          </p>
        </div>

        <div>
          {w.parts?.length ? (
            <ul className="divide-y divide-line">
              {w.parts.map((p) => (
                <li key={p.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{LABEL[p.key]}</div>
                    <div className="truncate text-[13px] text-muted">{p.reading}</div>
                  </div>
                  <div className="num text-right text-sm">
                    <span className="font-semibold">{p.points}</span>
                    <span className="text-muted"> / {p.max}</span>
                  </div>
                  <div className="col-span-2 h-1 overflow-hidden rounded-[2px] bg-sunken" aria-hidden>
                    <div data-fx="bar" className="h-full rounded-[2px] bg-cobalt" style={{ width: `${(p.points / p.max) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="h-1.5 w-full overflow-hidden rounded-[2px] bg-sunken" aria-hidden>
              <div className="h-full bg-cobalt" style={{ width: `${scorePct}%` }} />
            </div>
          )}
        </div>
      </div>

      {w.stale && (
        <Notice tone="amber" className="mt-5">
          Today&apos;s read of the chain did not go through, so this is the score from {w.day}. RialFi tries again shortly.
        </Notice>
      )}
      <p className="mt-5 border-t border-line pt-4 text-[13px] text-muted">
        Read from Ethereum and Base mainnet once a day. The score updates at 00:00 UTC ({localRefresh} your time), {timeUntil(w.nextRefreshAt)}. Each post keeps the boost it was scored with.
      </p>
    </Card>
  );
}
