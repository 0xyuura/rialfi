import type { Me } from "@/lib/api";
import { num } from "@/lib/format";
import { ProgressBar } from "./ui";

type Standing = Me["ranking"];

/** One plain sentence about the next tier: tiers follow the points ranking, so the target is a rank. */
export function nextTierSentence(r: Standing): string {
  const n = r.next;
  if (r.rank === 0) return "Get one post scored to enter the ranking at Spark.";
  if (!n.nextName) return "You hold the top tier. Tiers follow the ranking, so keep posting to stay there.";
  if (n.pointsNeeded <= 0) return `Match rank #${n.targetRank} to reach ${n.nextName}.`;
  return `${num(n.pointsNeeded, 1)} more points puts you level with rank #${n.targetRank}, which is ${n.nextName}.`;
}

/** Share of the way to the points of the next tier's last rank. */
export function nextTierPct(r: Standing): number {
  if (r.rank === 0) return 0;
  if (!r.next.nextName) return 100;
  const goal = r.totalPoints + r.next.pointsNeeded;
  return goal > 0 ? (r.totalPoints / goal) * 100 : 100;
}

export function TierProgress({ ranking, tone = "cobalt" }: { ranking: Standing; tone?: "cobalt" | "teal" }) {
  return (
    <div>
      <ProgressBar value={nextTierPct(ranking)} tone={tone} label="Progress to the next tier" />
      <p className="mt-1.5 text-xs text-muted">{nextTierSentence(ranking)}</p>
    </div>
  );
}
