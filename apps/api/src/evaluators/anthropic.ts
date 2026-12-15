/**
 * Panel member A — Claude (Anthropic SDK).
 * Determinism comes from strict structured output + schema validation; current Claude models reject
 * non-default sampling params, so the spec's `temperature = 0.1` is intentionally not sent.
 */
import Anthropic from "@anthropic-ai/sdk";
import { parseModelOutput } from "@rialfi/core";
import { EvaluatorError, OUTPUT_JSON_SCHEMA, type EvaluationRequest, type EvaluationResult, type Evaluator } from "./types.js";

export class AnthropicEvaluator implements Evaluator {
  readonly provider = "anthropic";
  private readonly client: Anthropic;

  constructor(
    readonly modelId: string,
    apiKey?: string,
  ) {
    this.client = new Anthropic(apiKey ? { apiKey } : {});
  }

  async evaluate(req: EvaluationRequest): Promise<EvaluationResult> {
    const t0 = Date.now();
    let res;
    try {
      res = await this.client.beta.messages.create({
        model: this.modelId,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: req.system,
        messages: [{ role: "user", content: req.payload }],
        output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_JSON_SCHEMA as unknown as Record<string, unknown> } },
      });
    } catch (e) {
      if (e instanceof Anthropic.BadRequestError) throw new EvaluatorError(this.provider, `bad request: ${e.message}`, false);
      if (e instanceof Anthropic.AuthenticationError) throw new EvaluatorError(this.provider, "invalid credentials", false);
      if (e instanceof Anthropic.RateLimitError) throw new EvaluatorError(this.provider, "rate limited");
      if (e instanceof Anthropic.APIError) throw new EvaluatorError(this.provider, `API error ${e.status}: ${e.message}`);
      throw new EvaluatorError(this.provider, (e as Error).message);
    }
    if (res.stop_reason === "refusal") {
      throw new EvaluatorError(this.provider, `refused (${res.stop_details?.category ?? "unknown"})`, false);
    }
    if (res.stop_reason === "max_tokens") throw new EvaluatorError(this.provider, "output truncated (max_tokens)");
    const raw = res.content
      .filter((b): b is Extract<(typeof res.content)[number], { type: "text" }> => b.type === "text")
      .map((b) => b.text)
      .join("");
    try {
      return { output: parseModelOutput(raw), raw, latencyMs: Date.now() - t0 };
    } catch (e) {
      throw new EvaluatorError(this.provider, (e as Error).message);
    }
  }
}
