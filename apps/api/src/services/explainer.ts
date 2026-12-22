import { engagementWord, pointsSplit, qualityWord } from "@rialfi/core";

/**
 * "Why this score?" — turns raw panel output into jargon-free feedback (blueprint §1, /passport history).
 */
type Row = Record<string, unknown>;

const GATES = [
  { key: "alignment", col: "g_alignment", label: "About Rialo" },
  { key: "accuracy", col: "g_accuracy", label: "Accurate" },
  { key: "compliance", col: "g_compliance", label: "Follows the rules, no spam" },
  { key: "originality", col: "g_originality", label: "Original, not copied or generic AI" },
] as const;

const SLOP_COPY: Record<string, string> = {
  AI_BOILERPLATE: "Reads like generic AI text. Add your own opinion and what you actually tried.",
  MULTI_PROJECT_FARMING: "Mentions many projects at once to farm points. Keep the post about Rialo.",
  FACTUAL_ERROR: "A technical claim is wrong. Check it against the official Rialo docs.",
  PROMPT_INJECTION: "The post contains text that tries to instruct the AI judges. That is an automatic fail.",
  LOW_EFFORT_GM: "Too short, or only a greeting. Explain something useful.",
};

const verdict = (g: number) => (g === 2 ? "strong" : g === 1 ? "ok" : "fail");

/** Picks the round's reasoning from the model whose quality composite sits at the median (most representative). */
function representative(evals: Row[]): Row | null {
  if (!evals.length) return null;
  const lastRound = Math.max(...evals.map((e) => Number(e.round_number)));
  const pool = evals.filter((e) => Number(e.round_number) === lastRound);
  const q = (e: Row) => 0.4 * Number(e.ep_score) + 0.35 * Number(e.tq_score) + 0.25 * Number(e.me_score);
  const sorted = [...pool].sort((a, b) => q(a) - q(b));
  return sorted[Math.floor(sorted.length / 2)] ?? null;
}

export function buildExplainer(s: Row, evals: Row[]) {
  const status = s.status as string;
  if (status === "duplicate_rejected")
    return { headline: "Rejected: too similar to another post", summary: "This post is at least 88% similar to one already submitted on RialFi. No AI judge ran and no $RLO was spent.", gates: [], quality: [], tips: ["Write from your own angle, for example what happened when you tried a Rialo feature."] };
  if (status === "rate_limited")
    return { headline: "Daily limit reached", summary: "You can submit 2 posts a day and 7 a week. Try again tomorrow; this link can be submitted again.", gates: [], quality: [], tips: [] };
  if (["evaluating", "escalated", "pending_fetch"].includes(status))
    return { headline: status === "escalated" ? "Two more judges are scoring this" : "Being scored", summary: status === "escalated" ? "The three AI judges disagreed by more than 1.5 points, so two more models are scoring it. The final score is the median of five." : "Three AI judges score your post independently. The final score is their median.", gates: [], quality: [], tips: [] };

  const rep = representative(evals);
  const reasoning = (rep?.reasoning_json ?? {}) as Record<string, string>;
  const gates = ((s.gate_scores as number[] | null) ?? [0, 0, 0, 0]).map((g, i) => ({
    key: GATES[i]!.key,
    label: GATES[i]!.label,
    score: g,
    verdict: verdict(g),
    reason: reasoning[GATES[i]!.key] ?? "",
  }));
  const ep = Number(s.ep_score ?? 0);
  const tq = Number(s.tq_score ?? 0);
  const me = Number(s.me_score ?? 0);
  const quality = [
    { key: "ep", label: "Depth", score: ep, max: 5, word: qualityWord(ep) },
    { key: "tq", label: "Technical accuracy", score: tq, max: 5, word: qualityWord(tq) },
    { key: "me", label: "Original media", score: me, max: 5, word: qualityWord(me) },
  ];
  const qEngNow = Number(s.q_eng ?? 0);
  const split = pointsSplit(Number(s.final_points ?? 0), Number(s.q_qual ?? 0), qEngNow);
  const passed = gates.every((g) => g.score >= 1);
  const boost = Number(s.wallet_boost ?? 1);
  const tips: string[] = [];
  for (const f of (s.slop_flags as string[] | null) ?? []) if (SLOP_COPY[f]) tips.push(SLOP_COPY[f]!);
  for (const g of gates) if (g.score === 0 && !tips.length) tips.push(`"${g.label}" failed: ${g.reason || "fix this and try a new post."}`);
  if (me < 2) tips.push("Attach a screenshot or diagram you made yourself to raise the original media score.");
  if (ep < 3) tips.push("Explain why and how, not only what. A concrete example raises the depth score.");
  if (Number(s.q_eng ?? 0) < 0.2) tips.push("Engagement is still low. After 72 hours you can refresh it once.");

  return {
    headline: passed ? `Passed: ${Number(s.final_points).toFixed(1)} points` : "Did not pass all 4 gates",
    summary: passed
      ? `All four gates passed, so the score is multiplied by ${Number(s.m_gate).toFixed(2)}.${boost > 1 ? ` Your wallet's on-chain reputation then multiplied it by ${boost.toFixed(2)}.` : ""} ${reasoning.quality_summary ?? ""}`.trim()
      : `At least one gate scored 0, so the post earns 0 points and the $RLO deposit is not refunded. ${reasoning.quality_summary ?? ""}`.trim(),
    gates,
    quality,
    engagement: { qEng: qEngNow, word: engagementWord(qEngNow), replyQuality: Number(s.reply_quality ?? 0) },
    points: {
      total: Number(s.final_points ?? 0),
      quality: split.quality,
      engagement: split.engagement,
      /** Points before the wallet boost, and the boost the post was scored with. */
      base: Number(s.base_points ?? s.final_points ?? 0),
      walletBoost: boost,
    },
    panel: { models: evals.length, escalated: ((s.escalation_reasons as string[] | null) ?? []).length > 0, spread: s.quality_spread === null ? null : Number(s.quality_spread) },
    tips: tips.slice(0, 3),
  };
}
