import type { Config } from "../config.js";
import { AnthropicEvaluator } from "./anthropic.js";
import { GeminiEvaluator, OpenAICompatibleEvaluator } from "./rest.js";
import { HeuristicEvaluator } from "./heuristic.js";
import type { Evaluator } from "./types.js";

export * from "./types.js";
export { HeuristicEvaluator } from "./heuristic.js";

export interface Panel {
  round1: Evaluator[]; // 3 heterogeneous models
  escalation: Evaluator[]; // 2 extra models for round 2 (→ 5-model median)
  mode: "live" | "heuristic";
}

/**
 * Round 1: Claude + Gemini + OpenAI/open-weights. Round 2 adds two more models.
 * Missing keys → the heuristic dev panel, but only when ALLOW_HEURISTIC_PANEL=1.
 */
export function createPanel(cfg: Config, env = process.env): Panel {
  const hasAnthropic = Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN);
  const google = env.GOOGLE_API_KEY ?? env.GEMINI_API_KEY;
  const openai = env.OPENAI_API_KEY;
  const openWeights = env.OPEN_WEIGHTS_API_KEY && env.OPEN_WEIGHTS_BASE_URL;

  if (hasAnthropic && google && (openai || openWeights)) {
    const third = openai
      ? new OpenAICompatibleEvaluator("openai", cfg.models.openai, openai)
      : new OpenAICompatibleEvaluator("open_weights", env.OPEN_WEIGHTS_MODEL ?? "llama-3.3-70b", env.OPEN_WEIGHTS_API_KEY!, env.OPEN_WEIGHTS_BASE_URL!);
    return {
      mode: "live",
      round1: [new AnthropicEvaluator(cfg.models.anthropic), new GeminiEvaluator(cfg.models.google, google), third],
      escalation: [new AnthropicEvaluator(cfg.models.escalationAnthropic), new GeminiEvaluator(cfg.models.escalationGoogle, google)],
    };
  }
  if (!cfg.allowHeuristicPanel) {
    throw new Error("AI panel needs ANTHROPIC_API_KEY, GOOGLE_API_KEY and OPENAI_API_KEY (or OPEN_WEIGHTS_*). Set ALLOW_HEURISTIC_PANEL=1 for offline dev.");
  }
  return {
    mode: "heuristic",
    round1: [new HeuristicEvaluator("heuristic-a", 0, "dev-a"), new HeuristicEvaluator("heuristic-b", -0.5, "dev-b"), new HeuristicEvaluator("heuristic-c", 0.5, "dev-c")],
    escalation: [new HeuristicEvaluator("heuristic-d", 0, "dev-d"), new HeuristicEvaluator("heuristic-e", 0, "dev-e")],
  };
}
