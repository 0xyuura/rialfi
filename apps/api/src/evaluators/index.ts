import { getVercelOidcToken } from "@vercel/oidc";
import { ApiError } from "../context";
import type { Config } from "../config";
import { AnthropicEvaluator } from "./anthropic";
import { GeminiEvaluator, OpenAICompatibleEvaluator } from "./rest";
import { HeuristicEvaluator } from "./heuristic";
import type { Evaluator } from "./types";

export * from "./types";
export { HeuristicEvaluator } from "./heuristic";

export interface Panel {
  round1: Evaluator[]; // 3 heterogeneous models
  escalation: Evaluator[]; // 2 extra models for round 2 (→ 5-model median)
  mode: "live" | "heuristic" | "unavailable";
  retryAt?: number;
  ready?: () => Promise<boolean>;
}

/**
 * Round 1: Anthropic + Gemini + OpenAI/open-weights. Round 2 adds two more models.
 * Otherwise try Gateway. Only an explicitly enabled offline demo may use heuristics.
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
  // Resolve OIDC for each invocation. A module-scoped token would expire on a warm instance.
  const unavailable: Panel = { mode: "unavailable", round1: [], escalation: [] };
  if (env.AI_GATEWAY_API_KEY || (env.VERCEL && !cfg.demoMode && env.RIALFI_GATEWAY !== "off")) {
    const credential = async () => env.AI_GATEWAY_API_KEY || (await getVercelOidcToken());
    const models = (
      env.RIALFI_GATEWAY_MODELS ?? "anthropic/claude-haiku-4.5,google/gemini-3-flash,openai/gpt-5.4-mini,anthropic/claude-sonnet-4.6,openai/gpt-5-mini"
    )
      .split(",")
      .map((s) => s.trim());
    if (
      models.length !== 5 ||
      new Set(models).size !== 5 ||
      models.some((s) => !/^[-.\w]+\/[-.\w]+$/.test(s)) ||
      new Set(models.slice(0, 3).map((m) => m.split("/")[0])).size < 3
    )
      return unavailable;
    const panel = models.map((m) => new OpenAICompatibleEvaluator(m.split("/")[0]!, m, credential, "https://ai-gateway.vercel.sh/v1"));
    return {
      mode: "live",
      round1: panel.slice(0, 3),
      escalation: panel.slice(3),
      ready: async () => {
        try {
          return !!(await credential());
        } catch {
          return false;
        }
      },
    };
  }
  if (!cfg.demoMode || !cfg.allowHeuristicPanel || (cfg.deployment && cfg.scorerKey)) return unavailable;
  return {
    mode: "heuristic",
    round1: [
      new HeuristicEvaluator("heuristic-a", 0, "dev-a"),
      new HeuristicEvaluator("heuristic-b", -0.5, "dev-b"),
      new HeuristicEvaluator("heuristic-c", 0.5, "dev-c"),
    ],
    escalation: [new HeuristicEvaluator("heuristic-d", 0, "dev-d"), new HeuristicEvaluator("heuristic-e", 0, "dev-e")],
  };
}

export async function scoringReady(panel: Panel) {
  return (
    (panel.retryAt ?? 0) <= Date.now() &&
    panel.mode !== "unavailable" &&
    panel.round1.length === 3 &&
    panel.escalation.length === 2 &&
    (!panel.ready || (await panel.ready()))
  );
}
export async function requirePanel(panel: Panel) {
  if (!(await scoringReady(panel))) throw new ApiError(503, "PANEL_UNAVAILABLE", "Scoring is paused. Try again when the panel is available.");
}
