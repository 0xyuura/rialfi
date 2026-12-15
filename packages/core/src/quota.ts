import { SCORING } from "./scoring";
import { addDays, dayIndex } from "./checkin";

/** Max 2 submissions per UTC day and 7 per rolling 7 UTC days, across all platforms (spec §3.1). */
export function quotaStatus(submittedDays: readonly string[], today: string) {
  const t = dayIndex(today);
  const dailyUsed = submittedDays.filter((d) => d === today).length;
  const weeklyUsed = submittedDays.filter((d) => {
    const g = t - dayIndex(d);
    return g >= 0 && g < 7;
  }).length;
  const { dailyMax, weeklyMax } = SCORING.quotas;
  return {
    dailyUsed,
    dailyMax,
    weeklyUsed,
    weeklyMax,
    weekStart: addDays(today, -6),
    allowed: dailyUsed < dailyMax && weeklyUsed < weeklyMax,
    reason: dailyUsed >= dailyMax ? "DAILY_LIMIT" : weeklyUsed >= weeklyMax ? "WEEKLY_LIMIT" : null,
  } as const;
}
