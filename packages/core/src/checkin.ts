/**
 * Daily Check-In streak engine (blueprint §2.1). UTC days are ISO "YYYY-MM-DD" strings.
 * Rest Day Grace: one missed day per 14 days keeps the streak alive.
 */
import type { CheckinMode } from "./types";

export const REST_DAY_COOLDOWN_DAYS = 14;

export const CONSISTENCY_POINTS: Record<CheckinMode, number> = {
  free_sig: 5,
  auto_via_submit: 5,
  rlo_boosted: 15,
};

export type Milestone = "consistent_starter" | "weekly_refund_voucher" | "epoch_shield";

export const MILESTONE_COPY: Record<Milestone, string> = {
  consistent_starter: "Badge Consistent Starter (+25 Trust Score)",
  weekly_refund_voucher: "This week's check-in stake back, plus 1 free submission voucher",
  epoch_shield: "Epoch shield: your social score does not decay this epoch, plus a 5% Trust bonus",
};

export function utcDay(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function dayIndex(day: string): number {
  const t = Date.parse(day + "T00:00:00Z");
  if (Number.isNaN(t)) throw new Error(`invalid UTC day: ${day}`);
  return Math.floor(t / 86_400_000);
}

export function addDays(day: string, n: number): string {
  return new Date((dayIndex(day) + n) * 86_400_000).toISOString().slice(0, 10);
}

export interface StreakState {
  currentStreak: number;
  bestStreak: number;
  lastCheckinDay: string | null;
  restDayUsedAt: string | null;
}

export interface CheckinOutcome {
  next: StreakState;
  usedRestDay: boolean;
  consistencyPoints: number;
  milestones: Milestone[];
}

export function restDayAvailable(state: Pick<StreakState, "restDayUsedAt">, today: string): boolean {
  return state.restDayUsedAt === null || dayIndex(today) - dayIndex(state.restDayUsedAt) >= REST_DAY_COOLDOWN_DAYS;
}

export function applyCheckin(state: StreakState, today: string, mode: CheckinMode): CheckinOutcome {
  const t = dayIndex(today);
  let usedRestDay = false;
  let streak: number;
  let restDayUsedAt = state.restDayUsedAt;

  if (state.lastCheckinDay === null) {
    streak = 1;
  } else {
    const gap = t - dayIndex(state.lastCheckinDay);
    if (gap <= 0) throw new Error("ALREADY_CHECKED_IN");
    if (gap === 1) streak = state.currentStreak + 1;
    else if (gap === 2 && restDayAvailable(state, today)) {
      // the missed day becomes the rest day
      streak = state.currentStreak + 1;
      usedRestDay = true;
      restDayUsedAt = addDays(today, -1);
    } else streak = 1;
  }

  const milestones: Milestone[] = [];
  if (streak === 3) milestones.push("consistent_starter");
  if (streak % 7 === 0) milestones.push("weekly_refund_voucher");
  if (streak % 14 === 0) milestones.push("epoch_shield");

  return {
    next: { currentStreak: streak, bestStreak: Math.max(state.bestStreak, streak), lastCheckinDay: today, restDayUsedAt },
    usedRestDay,
    consistencyPoints: CONSISTENCY_POINTS[mode],
    milestones,
  };
}

/** Streak as displayed today: an un-checked-in streak is still alive if it can be rescued today. */
export function liveStreak(state: StreakState, today: string): number {
  if (!state.lastCheckinDay) return 0;
  const gap = dayIndex(today) - dayIndex(state.lastCheckinDay);
  if (gap <= 1) return state.currentStreak;
  if (gap === 2 && restDayAvailable(state, today)) return state.currentStreak;
  return 0;
}

export type CalendarStatus = "checked" | "boosted" | "rest" | "missed" | "today" | "upcoming" | "before";

export function calendar7d(
  history: ReadonlyArray<{ day: string; mode: CheckinMode; usedRestDay: boolean }>,
  today: string,
  restDayUsedAt: string | null,
  /** The account's first UTC day: earlier days were never missable. */
  since?: string,
): Array<{ day: string; status: CalendarStatus }> {
  const byDay = new Map(history.map((h) => [h.day, h]));
  const out: Array<{ day: string; status: CalendarStatus }> = [];
  for (let i = 6; i >= 0; i--) {
    const day = addDays(today, -i);
    const h = byDay.get(day);
    let status: CalendarStatus;
    if (h) status = h.mode === "rlo_boosted" ? "boosted" : "checked";
    else if (day === restDayUsedAt) status = "rest";
    else if (day === today) status = "today";
    else if (since && day < since) status = "before";
    else status = "missed";
    out.push({ day, status });
  }
  return out;
}
