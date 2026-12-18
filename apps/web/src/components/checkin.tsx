"use client";

import { useState } from "react";
import { CONSISTENCY_POINTS, DailyCheckInAbi } from "@rialfi/core/client";
import type { Address } from "viem";
import { api, type CheckinStatus } from "@/lib/api";
import { useWallet } from "@/lib/wallet";
import { rlo } from "@/lib/format";
import { Button, Card, Notice, PanelHead, cx } from "./ui";

type Day = CheckinStatus["calendar7d"][number];
const DAY: Record<Day["status"], { cls: string; label: string }> = {
  checked: { cls: "bg-teal text-white dark:text-canvas", label: "checked in" },
  boosted: { cls: "bg-ink text-canvas", label: "checked in with $RLO" },
  rest: { cls: "bg-amber-soft text-amber ring-1 ring-inset ring-amber/30", label: "rest day used" },
  missed: { cls: "text-faint ring-1 ring-inset ring-line", label: "missed" },
  today: { cls: "text-ink ring-2 ring-inset ring-ink", label: "today" },
  upcoming: { cls: "text-faint", label: "upcoming" },
  before: { cls: "text-faint opacity-50", label: "before you joined" },
};

const date = (d: string) => new Date(`${d}T00:00:00Z`);

/**
 * Daily check-in. With the in-app balance: one free signature a day, paying 1 to 10 $RLO to wallets
 * signed in with X. With the on-chain token: free, or boosted by staking $RLO (blueprint §2.1).
 */
export function CheckInCard({ status, onDone }: { status: CheckinStatus; onDone: () => void }) {
  const w = useWallet();
  const [busy, setBusy] = useState<"free" | "boost" | null>(null);
  const [msg, setMsg] = useState<{ tone: "teal" | "red"; text: string } | null>(null);
  const onchain = w.config?.rloMode === "onchain";
  const stake = rlo(status.boostedStakeAtto);

  const free = async () => {
    setBusy("free");
    setMsg(null);
    try {
      const signature = await w.signMessage(status.signMessage);
      const r = await api<{ streakDayCount: number; milestoneUnlocked: string | null; rewardAtto?: string }>("/v1/checkin", { body: { mode: "free_sig", signature } });
      const got = BigInt(r.rewardAtto ?? "0");
      const parts = [got > 0n ? `+${rlo(got)} added to your balance.` : null, r.milestoneUnlocked].filter(Boolean);
      if (parts.length) setMsg({ tone: "teal", text: parts.join(" ") });
      onDone();
    } catch (e) {
      setMsg({ tone: "red", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const boost = async () => {
    setBusy("boost");
    setMsg(null);
    try {
      let txHash: string | undefined;
      if (onchain && w.config?.chain) {
        // One transaction: an EIP-2612 permit signature, then checkInWithRloPermit.
        const amount = BigInt(status.boostedStakeAtto);
        const checkinAddr = w.config.chain.DailyCheckIn as Address;
        const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800);
        const { v, r, s } = await w.signPermit(checkinAddr, amount, deadline);
        txHash = await w.write({ address: checkinAddr, abi: DailyCheckInAbi, functionName: "checkInWithRloPermit", args: [amount, deadline, v, r, s] });
      }
      const r = await api<{ streakDayCount: number; milestoneUnlocked: string | null }>("/v1/checkin", { body: { mode: "rlo_boosted", txHash } });
      if (r.milestoneUnlocked) setMsg({ tone: "teal", text: r.milestoneUnlocked });
      onDone();
    } catch (e) {
      setMsg({ tone: "red", text: (e as Error).message.split("\n")[0]! });
    } finally {
      setBusy(null);
    }
  };

  const boosted = status.todayMode === "rlo_boosted";
  const reward = status.reward;
  const points = !onchain;
  const range = reward ? `${reward.minRlo} to ${reward.maxRlo} $RLO` : "";
  const today = BigInt(reward?.todayAtto ?? "0");
  return (
    <Card>
      <PanelHead title="Daily check-in">
        Streak <span className="font-semibold tabular-nums text-ink">{status.currentStreak}</span> {status.currentStreak === 1 ? "day" : "days"}, best <span className="font-semibold tabular-nums text-ink">{status.bestStreak}</span>
      </PanelHead>

      <ol data-fx="seq" className="mt-5 grid grid-cols-7 gap-1" aria-label="Last 7 days">
        {status.calendar7d.map((d) => {
          const s = DAY[d.status];
          return (
            <li key={d.day} className="flex flex-col items-center gap-1.5">
              <span className="text-[11px] text-muted">{date(d.day).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}</span>
              <span className={cx("num grid size-9 place-items-center rounded-[6px] text-[13px]", s.cls)} title={`${d.day}: ${s.label}`}>
                <span className="sr-only">{s.label}, </span>
                {date(d.day).getUTCDate()}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="mt-5">
        {points ? (
          !status.checkedInToday ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted">
                {reward?.eligible ? (
                  <>
                    Sign once to check in and get <b className="text-ink">{range}</b>.
                  </>
                ) : (
                  <>Sign once to check in. Sign in with X to also earn {range} a day.</>
                )}
              </p>
              <Button onClick={free} loading={busy === "free"} disabled={!!busy} variant="teal">
                Check in
              </Button>
            </div>
          ) : (
            <p className="text-sm">
              <span className="font-semibold text-teal">Checked in today{today > 0n ? <>, +<span className="num">{rlo(today)}</span></> : null}.</span>{" "}
              <span className="text-muted">{status.todayMode === "auto_via_submit" ? "Submitting a post counted as your check-in." : "Come back tomorrow."}</span>
            </p>
          )
        ) : !status.checkedInToday ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button onClick={free} loading={busy === "free"} disabled={!!busy} variant="teal">
              Check in free
            </Button>
            <Button onClick={boost} loading={busy === "boost"} disabled={!!busy} variant="secondary">
              Check in with {stake}
            </Button>
          </div>
        ) : boosted ? (
          <Notice tone="cobalt" title="Checked in with $RLO">
            Today&apos;s submission deposit is {status.todayDiscountPct}% off, and a missed day will not break your streak.
          </Notice>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              <span className="font-semibold text-teal">Checked in today.</span>{" "}
              <span className="text-muted">{status.todayMode === "auto_via_submit" ? "Submitting a post counted as your check-in." : "Come back tomorrow."}</span>
            </p>
            <Button onClick={boost} loading={busy === "boost"} disabled={!!busy} variant="secondary" size="sm">
              Upgrade with {stake}
            </Button>
          </div>
        )}
      </div>

      {points ? (
        <dl className="mt-5 grid gap-x-6 gap-y-2 border-t border-line pt-4 text-[13px] sm:grid-cols-2">
          <div>
            <dt className="font-semibold">Every day</dt>
            <dd className="text-muted">Sign a message, no transaction. +{CONSISTENCY_POINTS.free_sig} consistency points.</dd>
          </div>
          <div>
            <dt className="font-semibold">With X signed in</dt>
            <dd className="text-muted">A random {range} to your balance, once a day. Submitting a post also counts as the day&apos;s check-in.</dd>
          </div>
        </dl>
      ) : (
        <dl className="mt-5 grid gap-x-6 gap-y-2 border-t border-line pt-4 text-[13px] sm:grid-cols-2">
          <div>
            <dt className="font-semibold">Free</dt>
            <dd className="text-muted">Sign a message. +{CONSISTENCY_POINTS.free_sig} consistency points.</dd>
          </div>
          <div>
            <dt className="font-semibold">With {stake}</dt>
            <dd className="text-muted">+{CONSISTENCY_POINTS.rlo_boosted} points, half-price deposit today, streak shield. The stake comes back on day 7.</dd>
          </div>
        </dl>
      )}
      {(status.freeSubmitVouchers > 0 || status.restDayAvailable) && (
        <p className="mt-3 text-[13px] text-muted">
          {status.freeSubmitVouchers > 0 && (
            <>
              You have <b className="text-ink">{status.freeSubmitVouchers} free submission</b>.{" "}
            </>
          )}
          {status.restDayAvailable && "One missed day in the next 14 will not reset your streak."}
        </p>
      )}
      {msg && <Notice tone={msg.tone} className="mt-4">{msg.text}</Notice>}
    </Card>
  );
}
