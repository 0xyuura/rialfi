import type { Me } from "@/lib/api";
import { num } from "@/lib/format";
import { ProgressBar } from "./ui";

type Standing = Me["ranking"];

/** One plain sentence about the next tier: tiers follow the points ranking, so the target is a rank. */
export function nextTierSentence(r: Standing): string {
  const n = r.next;
  if (r.rank === 0) {
    if (r.totalPoints > 0) {
      const at = r.sync ? ` at the ${new Date(r.sync.nextSyncAt).toISOString().slice(11, 16)} UTC sync` : " at the next sync";
      return `Your ${num(r.totalPoints, 1)} points enter the leaderboard${at}.`;
    }
    return "Get one post scored. It enters the leaderboard at Stone at the next sync.";
  }
  if (!n.nextName) return "You hold the top tier. Tiers follow the leaderboard, so keep posting to stay there.";
  if (n.pointsNeeded <= 0) {
    const at = r.sync ? ` at the ${new Date(r.sync.nextSyncAt).toISOString().slice(11, 16)} UTC sync` : " at the next sync";
    return `Your points already match rank #${n.targetRank}. If nobody passes you first, you move up to ${n.nextName}${at}.`;
  }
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
