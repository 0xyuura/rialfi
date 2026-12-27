/**
 * 48h appeals / challenges (spec AC-08). $RLO bond → 5-model re-evaluation → upheld (bond + bonus back, score amended,
 * the challenged snapshot voided) or rejected (bond slashed: 50% incentive pool, 50% treasury).
 * A post can be appealed for 48 hours after it is scored. On chain, the appeal challenges the newest published snapshot
 * that includes the post; the next 6-hour sync publishes corrected standings under a new root.
 */
import { requirePanel } from "../evaluators/index";
import { spendRlo } from "./rlo";
import { keccak256, stringToHex } from "viem";
import { RLO_CONFIG, type Hex } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one, tx } from "../db";
import type { Session } from "./auth";
import { CHALLENGE_MS, challengeableSnapshot } from "./snapshots";
import { runPanel, scoreFromPanel } from "./worker";

export const REASON_CODES = { MISSCORED_AI: 1, PLAGIARISM: 2, BOT_ENGAGEMENT: 3, FACTUAL_ERROR: 4 } as const;
export type ReasonCode = keyof typeof REASON_CODES;


interface OpenInput {
  submissionId: string;
  reasonCode: ReasonCode;
  evidence: string;
  txHash?: Hex;
}

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

async function loadTarget(ctx: Ctx, submissionId: string) {
  const s = await one<Record<string, unknown>>(
    ctx.db,
    "SELECT s.* FROM submissions s WHERE s.id=$1",
    [submissionId],
  );
  if (!s) throw new ApiError(404, "NOT_FOUND", "submission not found");
  return s;
}

/** Window: 48 hours after the post was scored. */
export function disputeWindow(s: Record<string, unknown>, now: Date) {
  const deadline = s.scored_at ? new Date((s.scored_at as Date).getTime() + CHALLENGE_MS) : null;
  return { deadline, open: Boolean(deadline && now < deadline && s.status !== "finalized") };
}

export async function openDispute(ctx: Ctx, sess: Session, body: OpenInput) {
  await requirePanel(ctx.panel);
  if (typeof body.reasonCode !== "string" || !Object.hasOwn(REASON_CODES, body.reasonCode)) throw new ApiError(400, "INVALID_REASON", "unknown appeal reason");
  if (!isUuid(body.submissionId)) throw new ApiError(404, "NOT_FOUND", "submission not found");
  if (body.evidence !== undefined && typeof body.evidence !== "string") throw new ApiError(400, "EVIDENCE_REQUIRED", "explain the appeal in 10 to 2000 characters");
  const evidence = (body.evidence ?? "").trim();
  if (evidence.length < 10 || evidence.length > 2000) throw new ApiError(400, "EVIDENCE_REQUIRED", "explain the appeal in 10 to 2000 characters");
  const s = await loadTarget(ctx, body.submissionId);
  if (!["scored", "gate_failed", "finalized"].includes(s.status as string)) throw new ApiError(409, "NOT_DISPUTABLE", "only scored submissions can be appealed");
  const own = s.creator_id === sess.creatorId;
  if (own && body.reasonCode !== "MISSCORED_AI") throw new ApiError(400, "INVALID_REASON", "for your own post, choose 'The AI scored it wrong'");
  if (!own && body.reasonCode === "MISSCORED_AI") throw new ApiError(400, "INVALID_REASON", "'The AI scored it wrong' is only for your own posts");
  const w = disputeWindow(s, ctx.now());
  if (!w.open) throw new ApiError(409, "WINDOW_CLOSED", "the 48-hour appeal window has closed");
  const existing = await one(ctx.db, "SELECT 1 FROM disputes WHERE submission_id=$1 AND status IN ('open','re_evaluating')", [s.id]);
  if (existing) throw new ApiError(409, "DISPUTE_EXISTS", "this submission already has an open appeal");

  const evidenceCid = `rialfi-evidence:${keccak256(stringToHex(evidence))}`;
  const bond = RLO_CONFIG.disputeBond;
  let onchainId: bigint | null = null;
  let txHash: Hex | null = null;
  // The appeal also challenges the newest published snapshot that includes the post, so that root waits for the verdict.
  const snapshotRoot: Hex | null = (await challengeableSnapshot(ctx.db, s.scored_at as Date, ctx.now()))?.merkle_root ?? null;
  if (ctx.chain.enabled) {
    if (!snapshotRoot) {
      throw new ApiError(409, "SNAPSHOT_PENDING", "on-chain appeals open once a leaderboard snapshot includes this post (every 6 hours)", { deadline: w.deadline?.toISOString() });
    }
    if (!body.txHash) {
      return {
        requiresTx: true,
        bondAtto: bond.toString(),
        to: ctx.chain.deployment!.DisputeModule,
        calldata: ctx.chain.disputeCalldata(snapshotRoot, s.submission_hash as Hex, REASON_CODES[body.reasonCode], evidenceCid, bond),
        snapshotRoot,
        evidenceCid,
      };
    }
    const v = await ctx.chain.verifyDisputeOpened(body.txHash, sess.address, s.submission_hash as Hex).catch((e) => {
      throw new ApiError(422, "TX_INVALID", (e as Error).message);
    });
    onchainId = v.disputeId;
    txHash = body.txHash;
  }

  const id = await tx(ctx.db, async (c) => {
    const row = await one<{ id: string }>(
      c,
      `INSERT INTO disputes(onchain_dispute_id, submission_id, challenger_id, reason_code, evidence_cid, bond_amount_atto, status, deadline, onchain_tx_hash, previous_points, evidence_text, snapshot_root)
       VALUES ($1,$2,$3,$4,$5,$6,'open',$7,$8,$9,$10,$11) RETURNING id`,
      [onchainId?.toString() ?? null, s.id, sess.creatorId, body.reasonCode, evidenceCid, bond.toString(), w.deadline, txHash, s.final_points, evidence, snapshotRoot],
    );
    if (snapshotRoot) await c.query("UPDATE snapshots SET status='challenged' WHERE merkle_root=$1 AND status='proposed'", [snapshotRoot]);
    // Only one open appeal per post, even when several arrive at once.
    const flipped = await c.query("UPDATE submissions SET status='disputed' WHERE id=$1 AND status<>'disputed'", [s.id]);
    if (!flipped.rowCount) throw new ApiError(409, "DISPUTE_EXISTS", "this submission already has an open appeal");
    if (!ctx.chain.enabled) await spendRlo(c, sess.creatorId, bond, "dispute_bond", s.id as string);
    else await c.query("INSERT INTO rlo_ledger(creator_id, submission_id, tx_type, amount_atto, onchain_tx_hash) VALUES ($1,$2,'dispute_bond',$3,$4)", [
      sess.creatorId,
      s.id,
      (-bond).toString(),
      txHash,
    ]);
    return row!.id;
  });
  return { disputeId: id, status: "open", bondAtto: bond.toString(), deadline: w.deadline?.toISOString() ?? null };
}

/** 5-model re-evaluation and resolution. Runs from the worker loop (or immediately in tests). */
export async function resolveDispute(ctx: Ctx, disputeId: string) {
  const d = await one<Record<string, unknown>>(ctx.db, "UPDATE disputes SET status='re_evaluating' WHERE id=$1 AND status='open' RETURNING *", [disputeId]);
  if (!d) return null;
  try {
    const s = await one<Record<string, unknown>>(
      ctx.db,
      `SELECT s.*, cp.knowledge_base FROM submissions s LEFT JOIN campaigns cp ON cp.id=s.campaign_id WHERE s.id=$1`,
      [d.submission_id],
    );
    const { agg } = await runPanel(ctx, s!, { forceFive: true });
    const eng = { likes: s!.likes_count as number, reposts: s!.reposts_count as number, replies: s!.replies_count as number, impressions: s!.impressions_count as number };
    const sc0 = scoreFromPanel(agg, eng);
    // Re-scored with the wallet boost the post already has, so an appeal compares like with like.
    const boost = Number(s!.wallet_boost ?? 1);
    const sc = { ...sc0, points: sc0.points * boost };
    const prev = Number(d.previous_points);
    const reason = d.reason_code as ReasonCode;
    // Upheld when the 5-model panel moves the score materially in the direction the appeal argued.
    const upheld = reason === "MISSCORED_AI" ? sc.points > prev * 1.1 + 0.5 : sc.points < prev * 0.9;
    const prevStatus = Number(prev) > 0 ? "scored" : "gate_failed";
    const bond = BigInt(String(d.bond_amount_atto));
    const bonus = upheld ? (bond * 5000n) / 10_000n : 0n;

    await tx(ctx.db, async (c) => {
      if (upheld) {
        await c.query(
          `UPDATE submissions SET status=$2, gate_scores=$3, m_gate=$4, q_qual=$5, q_eng=$6, reply_quality=$7, final_points=$8, ep_score=$9, tq_score=$10, me_score=$11, slop_flags=$12, quality_spread=$13, base_points=$14 WHERE id=$1`,
          [
            s!.id,
            sc.pass ? "scored" : "gate_failed",
            agg.gates,
            sc.mGate.toFixed(2),
            sc.qQual.toFixed(4),
            sc.qEng.toFixed(4),
            agg.qr.toFixed(4),
            sc.points.toFixed(4),
            agg.ep.toFixed(2),
            agg.tq.toFixed(2),
            agg.me.toFixed(2),
            agg.slopFlags,
            agg.qualitySpread.toFixed(3),
            sc0.points.toFixed(4),
          ],
        );
      } else {
        await c.query("UPDATE submissions SET status=$2 WHERE id=$1", [s!.id, prevStatus]);
      }
    });

    // An upheld dispute changes points now; rank and tier follow at the next 6-hour leaderboard sync,
    // which also publishes the corrected standings under a new snapshot root.
    const attestation = keccak256(stringToHex(JSON.stringify({ disputeId, upheld, points: sc.points, gates: agg.gates })));
    let resolveTx: Hex | null = null;
    if (ctx.chain.enabled && d.onchain_dispute_id) {
      resolveTx = await ctx.chain.resolveDispute(BigInt(String(d.onchain_dispute_id)), upheld, attestation);
    }
    const voidedRoot = upheld && d.snapshot_root ? (d.snapshot_root as string) : null;
    const notes = upheld
      ? `Appeal upheld by a 5-model panel: score ${prev.toFixed(1)} → ${sc.points.toFixed(1)}. Bond refunded with a 50% bonus.`
      : `Appeal rejected: a 5-model panel gave ${sc.points.toFixed(1)} points (was ${prev.toFixed(1)}). The bond is kept: 50% to the incentive pool, 50% to the treasury.`;
    await tx(ctx.db, async (c) => {
      await c.query("UPDATE disputes SET status=$2, resolved_at=NOW(), resolution_notes=$3, reevaluation=$4 WHERE id=$1", [
        disputeId,
        upheld ? "upheld" : "rejected",
        notes,
        JSON.stringify({ gates: agg.gates, points: sc.points, previousPoints: prev, slopFlags: agg.slopFlags, voidedRoot, resolveTx }),
      ]);
      if (d.snapshot_root) {
        // Mirrors ScoreRoot.onDisputeClosed: upheld voids the root; otherwise it goes back to waiting out its window.
        if (upheld) await c.query("UPDATE snapshots SET status='voided' WHERE merkle_root=$1", [d.snapshot_root]);
        else
          await c.query(
            `UPDATE snapshots SET status='proposed' WHERE merkle_root=$1 AND status='challenged'
               AND NOT EXISTS (SELECT 1 FROM disputes x WHERE x.snapshot_root=$1 AND x.id<>$2 AND x.status IN ('open','re_evaluating'))`,
            [d.snapshot_root, disputeId],
          );
      }
      if (upheld) {
        await c.query("INSERT INTO rlo_ledger(creator_id, submission_id, tx_type, amount_atto, onchain_tx_hash) VALUES ($1,$2,'dispute_refund',$3,$4)", [
          d.challenger_id,
          s!.id,
          (bond + bonus).toString(),
          resolveTx,
        ]);
      }
    });
    return { disputeId, upheld, points: sc.points, previousPoints: prev, voidedRoot };
  } catch (e) {
    await ctx.db.query("UPDATE disputes SET status='open' WHERE id=$1 AND status='re_evaluating'", [disputeId]);
    throw e;
  }
}

export async function resolveOpenDisputes(ctx: Ctx, log: (m: string) => void = () => {}) {
  const rows = await many<{ id: string }>(ctx.db, "SELECT id FROM disputes WHERE status='open' ORDER BY created_at LIMIT 3");
  for (const r of rows) {
    try {
      const out = await resolveDispute(ctx, r.id);
      if (out) log(`dispute ${r.id}: ${out.upheld ? "UPHELD" : "REJECTED"}`);
    } catch (e) {
      log(`dispute ${r.id} re-evaluation failed: ${(e as Error).message}`);
    }
  }
}

export async function getDispute(ctx: Ctx, id: string) {
  if (!isUuid(id)) throw new ApiError(404, "NOT_FOUND", "appeal not found");
  const d = await one<Record<string, unknown>>(ctx.db, "SELECT d.*, d.bond_amount_atto::text AS bond_amount_atto FROM disputes d WHERE d.id=$1", [id]);
  if (!d) throw new ApiError(404, "NOT_FOUND", "appeal not found");
  // Public: who filed the appeal stays private.
  const { challenger_id: _who, ...rest } = d;
  return rest;
}

export async function listMyDisputes(ctx: Ctx, s: Session) {
  return many(
    ctx.db,
    `SELECT d.id, d.submission_id, d.reason_code, d.status, d.bond_amount_atto::text AS bond_amount_atto, d.resolution_notes, d.deadline, d.created_at, d.resolved_at, d.reevaluation
     FROM disputes d WHERE d.challenger_id=$1 ORDER BY d.created_at DESC LIMIT 50`,
    [s.creatorId],
  );
}
