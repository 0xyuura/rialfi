import type { ModelOutput } from "@rialfi/core";

export interface EvaluationRequest {
  system: string;
  payload: string;
}

export interface EvaluationResult {
  output: ModelOutput;
  raw: string;
  latencyMs: number;
}

/** One member of the heterogeneous AI panel. */
export interface Evaluator {
  readonly provider: string;
  readonly modelId: string;
  evaluate(req: EvaluationRequest): Promise<EvaluationResult>;
}

/** JSON Schema for structured outputs (ranges re-validated by ModelOutputSchema after parsing). */
export const OUTPUT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["gates", "quality", "qr_score", "slop_flags", "reasoning"],
  properties: {
    gates: {
      type: "object",
      additionalProperties: false,
      required: ["g_alignment", "g_accuracy", "g_compliance", "g_originality"],
      properties: {
        g_alignment: { type: "integer", enum: [0, 1, 2] },
        g_accuracy: { type: "integer", enum: [0, 1, 2] },
        g_compliance: { type: "integer", enum: [0, 1, 2] },
        g_originality: { type: "integer", enum: [0, 1, 2] },
      },
    },
    quality: {
      type: "object",
      additionalProperties: false,
      required: ["ep_score", "tq_score", "me_score"],
      properties: { ep_score: { type: "number" }, tq_score: { type: "number" }, me_score: { type: "number" } },
    },
    qr_score: { type: "number" },
    slop_flags: {
      type: "array",
      items: { type: "string", enum: ["AI_BOILERPLATE", "MULTI_PROJECT_FARMING", "FACTUAL_ERROR", "PROMPT_INJECTION", "LOW_EFFORT_GM"] },
    },
    reasoning: {
      type: "object",
      additionalProperties: false,
      required: ["alignment", "accuracy", "compliance", "originality", "quality_summary"],
      properties: {
        alignment: { type: "string" },
        accuracy: { type: "string" },
        compliance: { type: "string" },
        originality: { type: "string" },
        quality_summary: { type: "string" },
      },
    },
  },
} as const;

export class EvaluatorError extends Error {
  constructor(
    readonly provider: string,
    message: string,
    readonly retryable = true,
  ) {
    super(`[${provider}] ${message}`);
  }
}
