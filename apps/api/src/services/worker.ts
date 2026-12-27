/**
 * AI scoring worker: 3-model panel → median consensus → auto-escalation to 5 models → points →
 * $RLO deposit settlement (80% refund on pass / 50% burn + 50% pool on fail).
 */
import { keccak256, stringToHex } from "viem";
import {
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  aggregatePanel,
  buildUserPayload,
  parsePostNeeds,
  rulesForJudges,
  dayIndex,
  gateMultiplier,
  qEng,
  qQual,
  settleDeposit,
  submissionPoints,
  utcDay,
  type Hex,
  type ModelEvaluation,
  type PanelResult,
} from "@rialfi/core";
import { boostForScoring } from "./wallet-rep";
import { recordFromSubmission } from "./engagements";
import type { Ctx } from "../context";
import { many, one, tx, type Queryable } from "../db";
import { requirePanel, scoringReady, type Evaluator } from "../evaluators/index";

const MAX_ATTEMPTS = 5;
const LOCK_MS = 3 * 60_000;

type Row = Record<string, unknown>;

async function evaluateAll(evaluators: Evaluator[], system: string, payload: string) {
  return Promise.all(
    evaluators.map(async (e) => {
      const r = await e.evaluate({ system, payload });
      return { evaluator: e, ...r };
    }),
  );
}

async function storeEvals(q: Queryable, submissionId: string, round: number, results: Awaited<ReturnType<typeof evaluateAll>>) {
  for (const r of results) {
    const o = r.output;
    await q.query(
      `INSERT INTO ai_evaluations(submission_id, round_number, model_provider, model_id, prompt_version, g_alignment, g_accuracy, g_compliance, g_originality,
         ep_score, tq_score, me_score, qr_score, slop_flags, reasoning_json, response_hash, latency_ms)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (submission_id, round_number, model_provider, model_id) DO UPDATE SET
         g_alignment=EXCLUDED.g_alignment, g_accuracy=EXCLUDED.g_accuracy, g_compliance=EXCLUDED.g_compliance, g_originality=EXCLUDED.g_originality,
         ep_score=EXCLUDED.ep_score, tq_score=EXCLUDED.tq_score, me_score=EXCLUDED.me_score, qr_score=EXCLUDED.qr_score, slop_flags=EXCLUDED.slop_flags,
         reasoning_json=EXCLUDED.reasoning_json, response_hash=EXCLUDED.response_hash, latency_ms=EXCLUDED.latency_ms, created_at=NOW()`,
      [
        submissionId,
        round,
        r.evaluator.provider,
        r.evaluator.modelId,
        PROMPT_VERSION,
        o.gates.g_alignment,
        o.gates.g_accuracy,
        o.gates.g_compliance,
        o.gates.g_originality,
        o.quality.ep_score.toFixed(2),
        o.quality.tq_score.toFixed(2),
        o.quality.me_score.toFixed(2),
        o.qr_score.toFixed(3),
        o.slop_flags,
        JSON.stringify(o.reasoning),
        keccak256(stringToHex(r.raw)),
        r.latencyMs,
      ],
    );
  }
}

const asEvals = (rs: Awaited<ReturnType<typeof evaluateAll>>): ModelEvaluation[] => rs.map((r) => ({ provider: r.evaluator.provider, modelId: r.evaluator.modelId, output: r.output }));

/** The campaign's structured brief, appended to the knowledge base so every judge checks the same rules. */
export function briefRules(s: Row): string {
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  const keyPoints = list(s.key_points);
  const mention = list(s.must_mention);
  const avoid = list(s.avoid);
  const parts: string[] = [];
  if (keyPoints.length) parts.push(`Points a strong post makes:\n${keyPoints.map((x) => `- ${x}`).join("\n")}`);
  if (mention.length) parts.push(`The post must mention: ${mention.join(", ")}. A post that does not is not following the rules (g_compliance).`);
  if (avoid.length) parts.push(`The post should avoid:\n${avoid.map((x) => `- ${x}`).join("\n")}`);
  // The same post rules the submit step checks, so the judges score g_compliance against one list.
  parts.push(rulesForJudges(parsePostNeeds(s.post_needs, s.must_mention)));
  return `\n\nCampaign brief rules:\n${parts.join("\n")}`;
}

export function payloadFor(ctx: Ctx, s: Row) {
  return buildUserPayload({
    knowledgeBase: ((s.knowledge_base as string | null) || ctx.cfg.defaultKnowledgeBase) + briefRules(s),
    platform: s.platform as string,
    postedAt: (s.posted_at as Date).toISOString(),
    isThread: Boolean(s.is_thread),
    maxSimilarity: Number(s.max_similarity ?? 0),
    text: s.content_text as string,
    mediaDescriptions: (s.media_descriptions as string[]) ?? [],
    replies: (s.replies_sample as string[]) ?? [],
  });
}

/** Computes points from a consensus result (spec §3.1–3.2). PROMPT_INJECTION by majority is an automatic fail. */
export function scoreFromPanel(agg: PanelResult, eng: { likes: number; reposts: number; replies: number; impressions: number }) {
  const gm = gateMultiplier(agg.gates);
  const injected = agg.slopFlags.includes("PROMPT_INJECTION");
  const pass = gm.pass && !injected;
  const qq = qQual(agg.ep, agg.tq, agg.me);
  const qe = qEng(eng, agg.qr);
  return { pass, mGate: pass ? gm.mGate : 0, qQual: qq, qEng: qe, points: pass ? submissionPoints(gm.mGate, qq, qe) : 0 };
}

/** Round 1 (3 models) + optional round 2 (+2 models → 5-model median). `forceFive` is used for disputes. */
export async function runPanel(ctx: Ctx, s: Row, opts: { forceFive?: boolean; onEscalate?: (reasons: string[]) => Promise<void> } = {}) {
  await requirePanel(ctx.panel);
  const payload = payloadFor(ctx, s);
  const id = s.id as string;
  const evaluate = async (judges:Evaluator[])=>{
    try { return await evaluateAll(judges,SYSTEM_PROMPT,payload); }
    catch(error){
      // Pause new fee preflights on this instance during upstream failures.
      if(ctx.panel.mode==="live")ctx.panel.retryAt=Date.now()+60000;
      throw error;
    }
  };
  const r1 = await evaluate(ctx.panel.round1);
  await storeEvals(ctx.db, id, opts.forceFive ? 3 : 1, r1);
  let agg = aggregatePanel(asEvals(r1), { allowEscalation: true });
  const escalationReasons = opts.forceFive ? ["DISPUTE_REEVALUATION", ...agg.escalationReasons] : agg.escalationReasons;
  if (agg.escalate || opts.forceFive) {
    await opts.onEscalate?.(escalationReasons);
    const r2 = await evaluate(ctx.panel.escalation);
    await storeEvals(ctx.db, id, opts.forceFive ? 3 : 2, r2);
    agg = aggregatePanel([...asEvals(r1), ...asEvals(r2)], { allowEscalation: false });
  }
  return { agg, escalationReasons, firstSpread: escalationReasons.length ? undefined : agg.qualitySpread };
}

const SUBMISSION_SQL = `SELECT s.*, cp.knowledge_base, cp.key_points, cp.must_mention, cp.avoid, cp.post_needs, c.rialo_address FROM submissions s
  LEFT JOIN campaigns cp ON cp.id=s.campaign_id JOIN creators c ON c.id=s.creator_id WHERE s.id=$1`;

export async function processSubmission(ctx: Ctx, id: string) {
  const s = await one<Row>(ctx.db, SUBMISSION_SQL, [id]);
  if (!s || !["evaluating", "escalated"].includes(s.status as string)) return null;

  const { agg, escalationReasons } = await runPanel(ctx, s, {
    onEscalate: async (reasons) => {
      await ctx.db.query("UPDATE submissions SET status='escalated', escalation_reasons=$2 WHERE id=$1", [id, reasons]);
    },
  });
  const eng = { likes: s.likes_count as number, reposts: s.reposts_count as number, replies: s.replies_count as number, impressions: s.impressions_count as number };
  const sc = scoreFromPanel(agg, eng);
  // The wallet's on-chain reputation boosts a passing post (1.00x-3.00x); the post keeps this boost for good.
  const boost = sc.pass ? await boostForScoring(ctx, s.rialo_address as string) : 1;
  const finalPoints = sc.points * boost;

  // $RLO settlement: on-chain first (idempotent per submissionHash), then DB.
  const deposit = BigInt(String(s.deposit_atto ?? "0"));
  let settleTx: Hex | null = null;
  if (deposit > 0n && s.deposit_status === "held" && s.deposit_tx_hash && ctx.chain.enabled) {
    settleTx = await ctx.chain.settleSubmission(s.submission_hash as Hex, sc.pass);
  }
  const split = settleDeposit(deposit, sc.pass);

  await tx(ctx.db, async (c) => {
    await c.query(
      `UPDATE submissions SET status=$2, gate_scores=$3, m_gate=$4, q_qual=$5, q_eng=$6, reply_quality=$7, final_points=$8,
         ep_score=$9, tq_score=$10, me_score=$11, slop_flags=$12, escalation_reasons=$13, quality_spread=$14, scored_at=$17,
         deposit_status=CASE WHEN deposit_status='held' THEN $15 ELSE deposit_status END, settle_tx_hash=$16, eval_error=NULL, eval_locked_until=NULL,
         base_points=$18, wallet_boost=$19, scoring_mode=$20
       WHERE id=$1`,
      [
        id,
        sc.pass ? "scored" : "gate_failed",
        agg.gates,
        sc.mGate.toFixed(2),
        sc.qQual.toFixed(4),
        sc.qEng.toFixed(4),
        agg.qr.toFixed(4),
        finalPoints.toFixed(4),
        agg.ep.toFixed(2),
        agg.tq.toFixed(2),
        agg.me.toFixed(2),
        agg.slopFlags,
        escalationReasons,
        agg.perModelQuality.length ? (Math.max(...agg.perModelQuality) - Math.min(...agg.perModelQuality)).toFixed(3) : null,
        sc.pass ? "refunded" : "slashed",
        settleTx,
        ctx.now(),
        sc.points.toFixed(4),
        boost.toFixed(2),
        ctx.panel.mode,
      ],
    );
    if (deposit > 0n && s.deposit_status === "held") {
      if (sc.pass) {
        await c.query("INSERT INTO rlo_ledger(creator_id, submission_id, tx_type, amount_atto, onchain_tx_hash) VALUES ($1,$2,'submission_pass_refund',$3,$4)", [
          s.creator_id,
          id,
          split.refundToCreator.toString(),
          settleTx,
        ]);
      } else {
        // Nothing returns to the creator; the row documents the slash (burned + pool) for audit.
        await c.query("INSERT INTO rlo_ledger(creator_id, submission_id, tx_type, amount_atto, onchain_tx_hash) VALUES ($1,$2,'submission_slop_slash',0,$3)", [s.creator_id, id, settleTx]);
      }
    }
  });
  if (sc.pass) {
    // Points count now; rank and tier move at the next 6-hour leaderboard sync, so a quote/reply here is weighted by the synced tier.
    await recordFromSubmission(ctx, ctx.db, s as Parameters<typeof recordFromSubmission>[2]);
  }
  return { id, pass: sc.pass, points: finalPoints, basePoints: sc.points, walletBoost: boost, escalated: escalationReasons.length > 0, settlement: split };
}

/** Claims due rows with SKIP LOCKED so several workers can run side by side. */
export async function claimDue(ctx: Ctx, limit = 4): Promise<string[]> {
  return tx(ctx.db, async (c) => {
    const rows = await many<{ id: string }>(
      c,
      `SELECT id FROM submissions WHERE status IN ('evaluating','escalated') AND eval_attempts < $1
         AND (eval_locked_until IS NULL OR eval_locked_until < NOW()) ORDER BY submitted_at LIMIT $2 FOR UPDATE SKIP LOCKED`,
      [MAX_ATTEMPTS, limit],
    );
    if (rows.length) {
      await c.query("UPDATE submissions SET eval_locked_until=$2, eval_attempts=eval_attempts+1 WHERE id = ANY($1::uuid[])", [rows.map((r) => r.id), new Date(Date.now() + LOCK_MS)]);
    }
    return rows.map((r) => r.id);
  });
}

export async function runWorkerOnce(ctx: Ctx, log: (m: string) => void = () => {}) {
  const ids = await scoringReady(ctx.panel) ? await claimDue(ctx, process.env.VERCEL ? 1 : 4) : [];
  const results = [];
  for (const id of ids) {
    try {
      const r = await processSubmission(ctx, id);
      if (r) log(`scored ${id}: ${r.pass ? "PASS" : "FAIL"} ${r.points.toFixed(2)} pts${r.escalated ? " (escalated)" : ""}`);
      results.push(r);
    } catch (e) {
      const msg = (e as Error).message.slice(0, 500);
      log(`evaluation failed for ${id}: ${msg}`);
      // Exponential backoff between attempts; rows stay 'evaluating' so the deposit remains reclaimable on-chain after 7 days.
      const attempts = (await one<{ eval_attempts: number }>(ctx.db, "SELECT eval_attempts FROM submissions WHERE id=$1", [id]))?.eval_attempts ?? 1;
      await ctx.db.query("UPDATE submissions SET eval_error=$2, eval_locked_until=$3 WHERE id=$1", [id, msg, new Date(Date.now() + 30_000 * 2 ** attempts)]);
    }
  }
  await syncFreeCheckIns(ctx, log).catch((e) => log(`check-in sync failed: ${(e as Error).message}`));
  return results;
}

/** Records yesterday's and today's free check-ins on-chain together, through DailyCheckIn.recordFreeCheckIns (attestor). */
export async function syncFreeCheckIns(ctx: Ctx, log: (m: string) => void = () => {}) {
  if (!ctx.chain.enabled) return 0;
  const today = utcDay(ctx.now());
  const rows = await many<{ id: string; rialo_address: Hex; day: string }>(
    ctx.db,
    `SELECT d.id, c.rialo_address, to_char(d.utc_day,'YYYY-MM-DD') AS day FROM daily_checkins d JOIN creators c ON c.id=d.creator_id
     WHERE d.mode IN ('free_sig','auto_via_submit') AND d.onchain_tx_hash IS NULL AND d.utc_day = $1 LIMIT 200`,
    [today],
  );
  if (!rows.length) return 0;
  const txHash = await ctx.chain.recordFreeCheckIns(
    rows.map((r) => r.rialo_address),
    dayIndex(today),
  );
  await ctx.db.query("UPDATE daily_checkins SET onchain_tx_hash=$2 WHERE id = ANY($1::uuid[])", [rows.map((r) => r.id), txHash]);
  log(`synced ${rows.length} free check-ins on-chain (${txHash})`);
  return rows.length;
}
