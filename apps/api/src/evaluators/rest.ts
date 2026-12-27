/**
 * Panel members B (Google Gemini) and C (OpenAI-compatible: OpenAI or an open-weights model served in a TEE),
 * over their public REST APIs with JSON-schema constrained output.
 */
import { parseModelOutput } from "@rialfi/core";
import { EvaluatorError, OUTPUT_JSON_SCHEMA, type EvaluationRequest, type EvaluationResult, type Evaluator } from "./types";

async function postJson(provider: string, url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(45_000) });
  } catch (e) {
    throw new EvaluatorError(provider, `network: ${(e as Error).message}`);
  }
  if (!res.ok) throw new EvaluatorError(provider, `HTTP ${res.status}`, res.status >= 500 || res.status === 429);
  return res.json();
}

export class GeminiEvaluator implements Evaluator {
  readonly provider = "google";
  constructor(
    readonly modelId: string,
    private readonly apiKey: string,
  ) {}

  async evaluate(req: EvaluationRequest): Promise<EvaluationResult> {
    const t0 = Date.now();
    const data = (await postJson(
      this.provider,
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.modelId)}:generateContent`,
      { "x-goog-api-key": this.apiKey },
      {
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: [{ text: req.payload }] }],
        generationConfig: { temperature: 0.1, responseMimeType: "application/json", responseJsonSchema: OUTPUT_JSON_SCHEMA },
      },
    )) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }> };
    const raw = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!raw) throw new EvaluatorError(this.provider, `empty response (${data.candidates?.[0]?.finishReason ?? "no candidate"})`);
    try {
      return { output: parseModelOutput(raw), raw, latencyMs: Date.now() - t0 };
    } catch (e) {
      throw new EvaluatorError(this.provider, (e as Error).message);
    }
  }
}

export class OpenAICompatibleEvaluator implements Evaluator {
  constructor(
    readonly provider: string,
    readonly modelId: string,
    private readonly apiKey: string | (() => Promise<string>),
    private readonly baseUrl = "https://api.openai.com/v1",
  ) {}

  async evaluate(req: EvaluationRequest): Promise<EvaluationResult> {
    const t0 = Date.now();
    const data = (await postJson(
      this.provider,
      `${this.baseUrl}/chat/completions`,
      { authorization: `Bearer ${typeof this.apiKey === "function" ? await this.apiKey() : this.apiKey}` },
      {
        model: this.modelId,
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.payload },
        ],
        response_format: { type: "json_schema", json_schema: { name: "rialfi_evaluation", strict: true, schema: OUTPUT_JSON_SCHEMA } },
      },
    )) as { choices?: Array<{ message?: { content?: string; refusal?: string } }> };
    const msg = data.choices?.[0]?.message;
    if (msg?.refusal) throw new EvaluatorError(this.provider, `refused: ${msg.refusal}`, false);
    const raw = msg?.content ?? "";
    try {
      return { output: parseModelOutput(raw), raw, latencyMs: Date.now() - t0 };
    } catch (e) {
      throw new EvaluatorError(this.provider, (e as Error).message);
    }
  }
}
