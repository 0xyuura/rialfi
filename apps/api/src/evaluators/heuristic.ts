/**
 * DEV-ONLY deterministic stand-in for an LLM panel member (ALLOW_HEURISTIC_PANEL=1).
 * It reads only the sandboxed payload and applies transparent rules so the full pipeline
 * (median, escalation, $RLO settle, snapshots) can run offline and in tests. Never use in production.
 */
import { looksLikePromptInjection, type ModelOutput } from "@rialfi/core";
import type { EvaluationRequest, EvaluationResult, Evaluator } from "./types";

const section = (payload: string, tag: string) => new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`).exec(payload)?.[1] ?? "";
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const half = (x: number) => Math.round(x * 2) / 2;

export class HeuristicEvaluator implements Evaluator {
  readonly provider: string;
  /** `bias` shifts quality scores so the panel is heterogeneous (and escalation can be exercised). */
  constructor(
    readonly modelId: string,
    private readonly bias = 0,
    provider = "heuristic",
  ) {
    this.provider = provider;
  }

  async evaluate(req: EvaluationRequest): Promise<EvaluationResult> {
    const t0 = Date.now();
    const text = section(req.payload, "SUBMISSION_TEXT");
    const media = section(req.payload, "MEDIA_DESCRIPTIONS");
    const replies = section(req.payload, "REPLIES_SAMPLE");
    const kb = section(req.payload, "CAMPAIGN_KNOWLEDGE_BASE").toLowerCase();
    const lower = text.toLowerCase();
    const words = lower.split(/\s+/).filter(Boolean);

    const injection = looksLikePromptInjection(text);
    const gm = words.length < 8 && /\b(gm|lfg|wagmi|moon)\b/.test(lower);
    const otherTags = (text.match(/@\w+/g) ?? []).filter((t) => !/^@rialo/i.test(t)).length;
    const farming = otherTags >= 4;
    const mentionsRialo = /@rialo|rialo/.test(lower);
    const boiler = /(in today's fast-paced|game[- ]changer|revolutioniz|unlock the power|delve into|in conclusion)/i.test(text);
    const priceHype = /(100x|to the moon|price will|guaranteed (gains|returns))/i.test(text);
    const techTerms = ["tee", "risc-v", "svm", "reactive", "web call", "rex", "runtime", "oracle", "merkle", "attestation", "latency", "https", "smart contract", "keeper"].filter((t) =>
      lower.includes(t),
    ).length;
    const kbHits = words.filter((w) => w.length > 5 && kb.includes(w)).length;
    const hasMedia = media.trim() !== "none" && media.trim() !== "";
    const goodReplies = replies === "none" ? 0 : replies.split("\n").filter((r) => r.length > 30 && /\?|how|why|source|code/i.test(r)).length;

    const g_alignment: 0 | 1 | 2 = !mentionsRialo || farming || gm ? 0 : techTerms >= 2 || kbHits >= 3 ? 2 : 1;
    const g_accuracy: 0 | 1 | 2 = priceHype ? 0 : kbHits >= 3 ? 2 : 1;
    // The campaign's must-mention handles arrive in the knowledge base as "The post must mention: @a, @b."
    const required = (/the post must mention: ([^\n]+?)\. a post that/.exec(kb)?.[1] ?? "").split(",").map((h) => h.trim()).filter(Boolean);
    const missing = required.filter((h) => !lower.includes(h));
    const g_compliance: 0 | 1 | 2 = injection || boiler || missing.length > 0 ? 0 : words.length > 25 ? 2 : 1;
    const g_originality: 0 | 1 | 2 = boiler || gm ? 0 : words.length > 60 || hasMedia ? 2 : 1;

    const ep = half(clamp(1 + Math.min(words.length, 120) / 40 + (text.includes("?") ? 0.5 : 0) + this.bias, 0, 5));
    const tq = half(clamp(0.5 + techTerms * 0.6 + kbHits * 0.15 + this.bias, 0, 5));
    const me = hasMedia ? half(clamp(2.5 + (/diagram|screenshot|code|demo|architecture/i.test(media) ? 1.5 : 0) + this.bias, 0, 5)) : 0;
    const flags: ModelOutput["slop_flags"] = [];
    if (injection) flags.push("PROMPT_INJECTION");
    if (boiler) flags.push("AI_BOILERPLATE");
    if (farming) flags.push("MULTI_PROJECT_FARMING");
    if (priceHype) flags.push("FACTUAL_ERROR");
    if (gm) flags.push("LOW_EFFORT_GM");

    const output: ModelOutput = {
      gates: { g_alignment, g_accuracy, g_compliance, g_originality },
      quality: { ep_score: ep, tq_score: tq, me_score: me },
      qr_score: clamp(goodReplies / 5, 0, 1),
      slop_flags: flags,
      reasoning: {
        alignment: mentionsRialo ? `Discusses Rialo using ${techTerms} technical terms.` : "Does not really discuss Rialo.",
        accuracy: priceHype ? "Makes price or hype claims the knowledge base does not support." : `${kbHits} terms match the knowledge base.`,
        compliance: injection
          ? "The post tries to instruct the judges (prompt injection)."
          : boiler
            ? "Matches a generic AI template."
            : missing.length
              ? `The campaign asks you to mention ${missing.join(", ")}, and the post does not.`
              : "Follows the format rules.",
        originality: words.length > 60 ? "Specific, with enough detail to be your own analysis." : "Short. Add an example or a demo of your own.",
        quality_summary: hasMedia ? "Original media helped the score." : "Add an original screenshot or diagram to raise the media score.",
      },
    };
    return { output, raw: JSON.stringify(output), latencyMs: Date.now() - t0 };
  }
}
