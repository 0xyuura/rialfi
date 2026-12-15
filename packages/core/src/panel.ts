/**
 * 3-model AI panel: strict output schema, median consensus and escalation rules (spec §7.1).
 */
import { z } from "zod";
import { GATE_KEYS, SCORING, median, qualityComposite } from "./scoring";

export const SLOP_FLAGS = ["AI_BOILERPLATE", "MULTI_PROJECT_FARMING", "FACTUAL_ERROR", "PROMPT_INJECTION", "LOW_EFFORT_GM"] as const;

const gate = z.union([z.literal(0), z.literal(1), z.literal(2)]);
const q05 = z.number().min(0).max(5);

/** Exact JSON contract every panel model must return (spec §7.2 OUTPUT FORMAT). */
export const ModelOutputSchema = z
  .object({
    gates: z.object({ g_alignment: gate, g_accuracy: gate, g_compliance: gate, g_originality: gate }).strict(),
    quality: z.object({ ep_score: q05, tq_score: q05, me_score: q05 }).strict(),
    qr_score: z.number().min(0).max(1),
    slop_flags: z.array(z.enum(SLOP_FLAGS)),
    reasoning: z
      .object({
        alignment: z.string().max(600),
        accuracy: z.string().max(600),
        compliance: z.string().max(600),
        originality: z.string().max(600),
        quality_summary: z.string().max(600),
      })
      .strict(),
  })
  .strict();

export type ModelOutput = z.infer<typeof ModelOutputSchema>;

export interface ModelEvaluation {
  provider: string;
  modelId: string;
  output: ModelOutput;
}

export interface PanelResult {
  gates: [number, number, number, number];
  ep: number;
  tq: number;
  me: number;
  qr: number;
  perModelQuality: number[];
  qualitySpread: number;
  gateSpreads: number[];
  slopFlags: string[];
  escalate: boolean;
  escalationReasons: string[];
}

export const gateVector = (o: ModelOutput): [number, number, number, number] => [
  o.gates.g_alignment,
  o.gates.g_accuracy,
  o.gates.g_compliance,
  o.gates.g_originality,
];

/**
 * Median-aggregate N model evaluations. Escalation (round 1 only) when the per-model quality
 * composite spread (0–5 scale) exceeds 1.5, or any gate has a spread ≥ 2 (e.g. 0 vs 2 votes).
 */
export function aggregatePanel(evals: readonly ModelEvaluation[], opts: { allowEscalation: boolean } = { allowEscalation: true }): PanelResult {
  if (evals.length < 3) throw new Error("panel needs at least 3 model evaluations");
  const outs = evals.map((e) => e.output);
  const gv = outs.map(gateVector);
  const gates = GATE_KEYS.map((_, j) => median(gv.map((g) => g[j]!))) as [number, number, number, number];
  // gate medians must stay integers for M_gate; with odd N they are.
  const gateSpreads = GATE_KEYS.map((_, j) => Math.max(...gv.map((g) => g[j]!)) - Math.min(...gv.map((g) => g[j]!)));
  const perModelQuality = outs.map((o) => qualityComposite(o.quality.ep_score, o.quality.tq_score, o.quality.me_score));
  const qualitySpread = Math.max(...perModelQuality) - Math.min(...perModelQuality);

  // A flag counts when a majority of the panel raised it.
  const flagCounts = new Map<string, number>();
  for (const o of outs) for (const f of new Set(o.slop_flags)) flagCounts.set(f, (flagCounts.get(f) ?? 0) + 1);
  const slopFlags = [...flagCounts].filter(([, c]) => c * 2 > outs.length).map(([f]) => f);

  const escalationReasons: string[] = [];
  if (opts.allowEscalation) {
    if (qualitySpread > SCORING.escalationSpread) escalationReasons.push(`QUALITY_SPREAD_${qualitySpread.toFixed(2)}`);
    GATE_KEYS.forEach((k, j) => {
      if (gateSpreads[j]! >= 2) escalationReasons.push(`GATE_SPLIT_${k.toUpperCase()}`);
    });
  }

  return {
    gates,
    ep: median(outs.map((o) => o.quality.ep_score)),
    tq: median(outs.map((o) => o.quality.tq_score)),
    me: median(outs.map((o) => o.quality.me_score)),
    qr: median(outs.map((o) => o.qr_score)),
    perModelQuality,
    qualitySpread,
    gateSpreads,
    slopFlags,
    escalate: escalationReasons.length > 0,
    escalationReasons,
  };
}

/** Parse raw model text into a validated ModelOutput (tolerates a stray ```json fence, nothing else). */
export function parseModelOutput(raw: string): ModelOutput {
  let t = raw.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t);
  if (fence) t = fence[1]!;
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("model output contains no JSON object");
  const parsed = ModelOutputSchema.safeParse(JSON.parse(t.slice(start, end + 1)));
  if (!parsed.success) throw new Error(`model output failed schema: ${parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; ")}`);
  return parsed.data;
}
