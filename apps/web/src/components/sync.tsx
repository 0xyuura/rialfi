"use client";

import { useEffect, useState } from "react";
import type { SyncInfo } from "@/lib/api";
import { cx } from "@/components/ui";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The current time, ticking each second after mount (null on the server, so markup never mismatches). */
export function useNow(stepMs = 1000) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), stepMs);
    return () => window.clearInterval(t);
  }, [stepMs]);
  return now;
}

const two = (n: number) => String(n).padStart(2, "0");

/** "12:00 UTC". */
export function utcTime(iso: string | number) {
  const d = new Date(iso);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
}

/** "19:00 GMT+7" in the reader's own zone, or null when that zone is UTC. */
export function localTime(iso: string | number) {
  const d = new Date(iso);
  if (d.getTimezoneOffset() === 0) return null;
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
}

/** "3h 12m 08s", or "48s" in the last minute. */
export function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${two(m)}m ${two(sec)}s`;
  if (m > 0) return `${m}m ${two(sec)}s`;
  return `${sec}s`;
}

/**
 * The sync schedule drawn as one UTC day: four sync marks (00, 06, 12, 18), the stretch already on the
 * board in ink, the stretch since the last sync in a lighter line (points scored there wait for the next
 * sync), and a "Now" mark. Everything on it comes from the sync the API reports and the reader's clock.
 */
export function SyncRail({ sync, now, className }: { sync: SyncInfo; now: number; className?: string }) {
  const synced = new Date(sync.syncedAt).getTime();
  const next = new Date(sync.nextSyncAt).getTime();
  const dayStart = Math.floor(now / DAY) * DAY;
  const at = (t: number) => Math.max(0, Math.min(100, ((t - dayStart) / DAY) * 100));
  const step = sync.intervalHours * HOUR;
  const marks = Array.from({ length: Math.round(24 / sync.intervalHours) + 1 }, (_, i) => dayStart + i * step);
  const syncedPos = at(synced);
  const nowPos = at(now);
  return (
    <div className={cx("relative select-none", className)}>
      <div className="relative h-14">
        {/* Now marker */}
        <div className="absolute bottom-[22px] top-0 w-px bg-ink" style={{ left: `${nowPos}%` }} aria-hidden>
          <span className={cx("absolute top-0 whitespace-nowrap text-[11px] font-medium", nowPos > 88 ? "right-1.5" : "left-1.5")}>
            Now <span className="num font-normal text-muted">{utcTime(now).replace(" UTC", "")}</span>
          </span>
        </div>
        {/* Track */}
        <div className="absolute inset-x-0 bottom-[26px] h-1 rounded-[2px] bg-sunken" aria-hidden>
          <div className="absolute inset-y-0 left-0 rounded-[2px] bg-ink" style={{ width: `${syncedPos}%` }} />
          <div className="absolute inset-y-0 rounded-[2px] bg-line-strong" style={{ left: `${syncedPos}%`, width: `${Math.max(0, nowPos - syncedPos)}%` }} />
        </div>
        {/* Sync marks */}
        {marks.map((t, i) => {
          const done = t <= synced;
          const upcoming = t === next;
          return (
            <div key={t} className="absolute bottom-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${at(t)}%` }} aria-hidden>
              <span
                className={cx(
                  "mb-[7px] block size-2.5 rounded-[3px] border-2",
                  done ? "border-ink bg-ink" : upcoming ? "border-ink bg-surface" : "border-line-strong bg-surface",
                  (i === 0 || i === marks.length - 1) && "invisible",
                )}
              />
              <span className={cx("num text-[11px]", upcoming ? "font-semibold text-ink" : done ? "text-muted" : "text-faint")}>{i === marks.length - 1 ? "24:00" : utcTime(t).replace(" UTC", "")}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Movement since the previous sync, in words for screen readers and as a mark on screen. */
export function Move({ change, isNew, className }: { change?: number | null; isNew?: boolean; className?: string }) {
  if (isNew)
    return (
      <span className={cx("inline-flex items-center rounded-[4px] bg-cobalt-soft px-1 text-[10.5px] font-semibold uppercase tracking-[0.03em] text-cobalt", className)}>
        New<span className="sr-only"> on the board since the last sync</span>
      </span>
    );
  if (change === null || change === undefined || change === 0)
    return (
      <span className={cx("inline-block w-6 text-center text-faint", className)}>
        <span aria-hidden>–</span>
        <span className="sr-only">{change === 0 ? "Same place as the last sync" : "No earlier sync to compare"}</span>
      </span>
    );
  const up = change > 0;
  return (
    <span className={cx("num inline-flex items-center gap-0.5 text-xs font-semibold", up ? "text-emerald" : "text-red", className)}>
      <svg aria-hidden viewBox="0 0 8 8" className={cx("size-2", !up && "rotate-180")}>
        <path d="M4 1 7.5 6.5h-7z" fill="currentColor" />
      </svg>
      <span aria-hidden>{Math.abs(change)}</span>
      <span className="sr-only">{up ? `Up ${change}` : `Down ${-change}`} {Math.abs(change) === 1 ? "place" : "places"} since the last sync</span>
    </span>
  );
}
