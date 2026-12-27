/**
 * DEV-ONLY deterministic stand-in for an LLM panel member (ALLOW_HEURISTIC_PANEL=1).
 * It reads only the sandboxed payload and applies transparent rules so the full pipeline
 * (median, escalation, $RLO settle, snapshots) can run offline and in tests. Never use in production.
 */
import { evaluateHeuristics } from "@rialfi/core";
import type { EvaluationRequest, EvaluationResult, Evaluator } from "./types";

const section = (payload: string, tag: string) => new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`).exec(payload)?.[1] ?? "";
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
    const output = evaluateHeuristics(text, kb, media, replies, this.bias);
    return { output, raw: JSON.stringify(output), latencyMs: Date.now() - t0 };
  }
}
