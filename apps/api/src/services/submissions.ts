import { ACTIVE_STATUSES, checkOriginality } from "./originality";
import { requirePanel } from "../evaluators/index";
import {
  AdapterError,
  PLATFORM_LABEL,
  RIALO_MENTION,
  RLO_BALANCE,
  RLO_CONFIG,
  formatRlo,
  TIERS,
  detectPlatform,
  finalize,
  looksLikePromptInjection,
  qEng,
  quotaStatus,
  refreshFee,
  submissionPoints,
  utcDay,
  isDuplicate,
  checkPostRules,
  parsePostNeeds,
  type CanonicalPost,
  type Hex,
  type SocialPlatform,
} from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one, toVector, tx } from "../db";
import { submissionHashFor } from "../chain";
import type { Session } from "./auth";
import { applyCheckinTx } from "./checkin";
import { chargeRlo, onchainRlo, pendingPayouts, spendableRlo, verifyRloPayment } from "./rlo";
import { buildExplainer } from "./explainer";

export interface DemoContent {
  text: string;
  mediaDescriptions?: string[];
  likes?: number;
  reposts?: number;
  replies?: number;
  impressions?: number;
  repliesSample?: string[];
  isThread?: boolean;
  /** Demo only: link of the X post this one quotes. */
  quotes?: string;
  /** Demo only: link of the X post this one replies to. */
  replyTo?: string;
}

export const X_ONLY_MESSAGE = "RialFi takes posts from X only. Paste a link like https://x.com/<handle>/status/<id>.";

export interface SubmitInput {
  url: string;
  campaignSlug?: string;
  txHash?: Hex;
  demoContent?: DemoContent;
}

interface Check {
  key: string;
  label: string;
  ok: boolean;
  detail?: string;
}

const MAX_POST_AGE_DAYS = 14;

export async function snapshot(ctx: Ctx, url: string, identityUserId: string | null, handle: string | null, demo?: DemoContent): Promise<CanonicalPost> {
  const found = detectPlatform(ctx.adapters, url);
  if (!found) throw new ApiError(400, "INVALID_URL", X_ONLY_MESSAGE);
  if (demo) {
    if (!ctx.cfg.demoMode) throw new ApiError(403, "DEMO_DISABLED", "demo mode is off on this server");
    const media = demo.mediaDescriptions ?? [];
    // Demo snapshots are still bound to the handle in the URL, so you can't submit someone else's post.
    const urlHandle = (found.parsed.handle ?? "unknown").replace(/^@/, "").toLowerCase();
    const sameAuthor = handle !== null && handle.replace(/^@/, "").toLowerCase() === urlHandle;
    return finalize({
      platform: found.adapter.platform,
      externalPostId: found.parsed.externalPostId,
      canonicalUrl: found.parsed.canonicalUrl,
      authorPlatformUserId: sameAuthor && identityUserId ? identityUserId : `demo:${urlHandle}`,
      authorHandle: urlHandle,
      text: demo.text,
      postedAt: ctx.now(),
      mediaUrls: media.map((_, i) => `demo://media/${i}`),
      mediaDescriptions: media,
      hasOriginalMedia: media.length > 0,
      isThread: Boolean(demo.isThread),
      engagement: { likes: demo.likes ?? 0, reposts: demo.reposts ?? 0, replies: demo.replies ?? 0, impressions: demo.impressions ?? 0 },
      repliesSample: demo.repliesSample ?? [],
      quotedPostId: demo.quotes ? (detectPlatform(ctx.adapters, demo.quotes)?.parsed.externalPostId ?? undefined) : undefined,
      quotedAuthor: demo.quotes ? (detectPlatform(ctx.adapters, demo.quotes)?.parsed.handle ?? undefined) : undefined,
      replyToPostId: demo.replyTo ? (detectPlatform(ctx.adapters, demo.replyTo)?.parsed.externalPostId ?? undefined) : undefined,
      mentionsRialo: RIALO_MENTION.test(demo.text) || /\/rialo\b/i.test(demo.text),
    });
  }
  try {
    return await found.adapter.fetchPost(url);
  } catch (e) {
    if (e instanceof AdapterError) throw new ApiError(e.code === "UNAVAILABLE" ? 501 : e.code === "NOT_FOUND" ? 404 : 422, e.code, e.message);
    throw e;
  }
}

/** Shared pre-flight used by both the free preview and the real submit (blueprint §2.2 — before any $RLO tx). */
async function runChecks(ctx: Ctx, s: Session, input: SubmitInput) {
  await requirePanel(ctx.panel);
  const found = detectPlatform(ctx.adapters, input.url);
  if (!found) throw new ApiError(400, "INVALID_URL", X_ONLY_MESSAGE);
  const platform = found.adapter.platform as SocialPlatform;
  const identity = await one<{ id: string; platform_user_id: string; handle: string }>(
    ctx.db,
    "SELECT id, platform_user_id, handle FROM social_identities WHERE creator_id=$1 AND platform=$2 AND is_active LIMIT 1",
    [s.creatorId, platform],
  );
  const post = await snapshot(ctx, input.url, identity?.platform_user_id ?? null, identity?.handle ?? null, input.demoContent);
  const today = utcDay(ctx.now());

  const campaign = input.campaignSlug
    ? await one<{ id: string; title: string; status: string; min_tier: number; allowed_platforms: string; starts_at: Date; ends_at: Date; must_mention: unknown; post_needs: unknown }>(
        ctx.db,
        "SELECT id, title, status, min_tier, allowed_platforms::text, starts_at, ends_at, must_mention, post_needs FROM campaigns WHERE slug=$1",
        [input.campaignSlug],
      )
    : null;
  if (input.campaignSlug && !campaign) throw new ApiError(404, "CAMPAIGN_NOT_FOUND", "campaign not found");
  const creator = (await one<{ current_tier: number }>(ctx.db, "SELECT current_tier FROM creators WHERE id=$1", [s.creatorId]))!;

  const days = await many<{ d: string }>(
    ctx.db,
    `SELECT to_char(submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS d FROM submissions WHERE creator_id=$1 AND submitted_at >= $2 AND status IN ${ACTIVE_STATUSES}`,
    [s.creatorId, new Date(ctx.now().getTime() - 8 * 86_400_000)],
  );
  const quota = quotaStatus(
    days.map((x) => x.d),
    today,
  );
  const existing = await one<{ id: string; status: string; creator_id: string }>(ctx.db, "SELECT id, status, creator_id FROM submissions WHERE platform=$1 AND external_post_id=$2", [
    platform,
    post.externalPostId,
  ]);

  const embedding = await ctx.embed(post.text);
  const candidate = { creator: s.creatorId, text: post.text, platform, externalId: post.externalPostId, embedding, demo: Boolean(input.demoContent) };
  const originality = await checkOriginality(ctx.db, candidate);
  const duplicateSimilarity = originality.similarity;

  // A flat fee per post, no vouchers, no escrow deposit. On chain the fee is a transfer from the wallet.
  const points = true;
  const onchain = onchainRlo(ctx);
  const feeAtto = RLO_BALANCE.submitFee;
  const balanceAtto = await spendableRlo(ctx, s.creatorId, s.address);
  const incomingAtto = onchain ? await pendingPayouts(ctx.db, s.creatorId) : 0n;
  const quote = { depositAtto: 0n, usesFreeVoucher: false, discountAppliedPct: 0 };
  const ageDays = (ctx.now().getTime() - post.postedAt.getTime()) / 86_400_000;

  const checks: Check[] = [
    { key: "public", label: "Link works and the post is public", ok: true },
    {
      key: "owner",
      label: `Your ${PLATFORM_LABEL[platform]} account is linked and wrote this post`,
      ok: Boolean(identity && identity.platform_user_id.toLowerCase() === post.authorPlatformUserId.toLowerCase()),
      detail: !identity ? `Link your ${PLATFORM_LABEL[platform]} account in Passport first` : undefined,
    },
    { key: "mention", label: "Mentions @RialoHQ (or posted in /rialo)", ok: post.mentionsRialo },
    { key: "fresh", label: `Posted in the last ${MAX_POST_AGE_DAYS} days`, ok: ageDays <= MAX_POST_AGE_DAYS },
    {
      key: "new",
      label: "Not submitted before",
      ok: !existing || (existing.status === "rate_limited" && existing.creator_id === s.creatorId),
    },
    { key: "duplicate", label: "Below the similarity and passage overlap limit", ok: !originality.blocked, detail: originality.detail },
    { key: "quota", label: `Within limits: ${quota.dailyUsed} of ${quota.dailyMax} today, ${quota.weeklyUsed} of ${quota.weeklyMax} this week`, ok: quota.allowed },
  ];
  if (campaign) {
    const now = ctx.now();
    checks.push({ key: "campaign", label: `Campaign "${campaign.title}" is running`, ok: campaign.status === "active" && now >= campaign.starts_at && now <= campaign.ends_at });
    checks.push({ key: "tier", label: campaign.min_tier > 0 ? `Your tier meets the campaign minimum (${TIERS[campaign.min_tier]?.name ?? campaign.min_tier})` : "Open to every tier", ok: creator.current_tier >= campaign.min_tier });
    checks.push({ key: "platform", label: `The campaign accepts ${PLATFORM_LABEL[platform]} posts`, ok: campaign.allowed_platforms.includes(platform) });
  }

  // Post rules: what the campaign asks for and the house rules. Both are checked before the fee is charged.
  const needs = campaign ? parsePostNeeds(campaign.post_needs, campaign.must_mention) : parsePostNeeds({});
  const rules = checkPostRules(post, needs);
  const missing = rules.filter((r) => r.group === "needs" && !r.ok);
  const broken = rules.filter((r) => r.group === "house" && !r.ok);
  checks.push({
    key: "needs",
    label: campaign ? "Has everything the campaign asks for" : `At least ${needs.minWords} words of your own`,
    ok: missing.length === 0,
    detail: missing.length ? missing.map((r) => `${r.label} (${r.detail})`).join("; ") : undefined,
  });
  checks.push({
    key: "house",
    label: "Follows the house rules",
    ok: broken.length === 0,
    detail: broken.length ? broken.map((r) => `${r.label} (${r.detail})`).join("; ") : undefined,
  });

  checks.push({
    key: "balance",
    label: onchain ? `Your wallet holds the ${formatRlo(feeAtto)} $RLO fee` : `Your balance covers the ${formatRlo(feeAtto)} $RLO fee`,
    ok: balanceAtto >= feeAtto,
    detail:
      onchain && incomingAtto > 0n
        ? `wallet ${formatRlo(balanceAtto)} $RLO, ${formatRlo(incomingAtto)} $RLO on its way`
        : `${onchain ? "wallet" : "balance"} ${formatRlo(balanceAtto)} $RLO`,
  });

  const warnings: string[] = [];
  if (!originality.blocked && originality.coverage >= 0.65) warnings.push(originality.detail + " Credit sources and add independent analysis.");
  if (looksLikePromptInjection(post.text)) warnings.push(`The post contains text that reads like an instruction to an AI. The judges treat that as a violation and the ${points ? "fee is not refunded" : "deposit can be lost"}.`);
  if (!post.hasOriginalMedia) warnings.push("Without an original image or diagram, the original media score will be 0. A screenshot of something you built or a diagram you drew helps.");

  const failed = checks.find((c) => !c.ok);
  return { candidate, platform, post, embedding, identity, campaign, quota, duplicateSimilarity, quote, checks, rules, warnings, failed, existing, today, points, feeAtto, balanceAtto, onchain };
}

export async function preflight(ctx: Ctx, s: Session, input: SubmitInput) {
  const r = await runChecks(ctx, s, input);
  const submissionHash = submissionHashFor(s.address, r.post.canonicalUrl);
  const engNow = qEng({ reposts: r.post.engagement.reposts, likes: r.post.engagement.likes, replies: r.post.engagement.replies, impressions: r.post.engagement.impressions }, 0);
  return {
    eligible: !r.failed,
    blockReason: r.failed?.key ?? null,
    duplicateSimilarity: r.duplicateSimilarity,
    requiresRloDepositAtto: r.quote.depositAtto.toString(),
    usesFreeVoucher: r.quote.usesFreeVoucher,
    discountAppliedPct: r.quote.discountAppliedPct,
    passRefundAtto: ((r.quote.depositAtto * RLO_CONFIG.passRefundBps) / 10_000n).toString(),
    feeAtto: r.feeAtto.toString(),
    balanceAtto: r.balanceAtto?.toString() ?? null,
    warnings: r.warnings,
    checks: r.checks,
    rules: r.rules,
    submissionHash,
    platform: r.platform,
    quota: r.quota,
    preview: {
      text: r.post.text,
      author: r.post.authorHandle,
      postedAt: r.post.postedAt.toISOString(),
      media: r.post.mediaDescriptions,
      engagement: r.post.engagement,
      canonicalUrl: r.post.canonicalUrl,
    },
    estimate: {
      // Impact simulator: a basic pass vs. a strong pass, with today's engagement.
      lowPoints: Math.round(submissionPoints(1, 0.4, engNow)),
      highPoints: Math.round(submissionPoints(1.5, 0.8, Math.min(1, engNow + 0.15))),
    },
    /** On chain: where the fee goes. The wallet sends `feeAtto` of `token` to `treasury`, then submits with the hash. */
    payment: r.onchain ? { token: ctx.chain.deployment!.RloToken, treasury: ctx.chain.treasury!, chainId: ctx.chain.deployment!.chainId } : null,
  };
}

export async function createSubmission(ctx: Ctx, s: Session, input: SubmitInput) {
  const r = await runChecks(ctx, s, input);
  const submissionHash = submissionHashFor(s.address, r.post.canonicalUrl);
  const baseCols = [r.campaign?.id ?? null, s.creatorId, r.platform, r.post.externalPostId, r.post.canonicalUrl, r.post.text, r.post.contentHash, r.post.postedAt];

  // Hard failures that never create a record.
  for (const key of ["owner", "mention", "fresh", "new", "campaign", "tier", "platform", "needs", "house"]) {
    const c = r.checks.find((x) => x.key === key && !x.ok);
    if (c) throw new ApiError(key === "new" ? 409 : 422, `CHECK_${key.toUpperCase()}`, c.detail ?? c.label, { checks: r.checks, rules: r.rules });
  }

  // AC-03: duplicates are recorded and rejected with zero LLM calls and zero $RLO spent.
  // AC-02: over-quota submissions are recorded as rate_limited.
  const terminal = isDuplicate(r.duplicateSimilarity) ? "duplicate_rejected" : !r.quota.allowed ? "rate_limited" : null;
  if (terminal) {
    const row = await tx(ctx.db, async (c) => {
      if (r.existing) await c.query("DELETE FROM submissions WHERE id=$1", [r.existing.id]);
      return one<{ id: string }>(
        c,
        `INSERT INTO submissions(campaign_id, creator_id, social_identity_id, platform, external_post_id, canonical_url, content_text, content_hash, posted_at, status, max_similarity, snapshot_source, submitted_at)
         VALUES ($1,$2,$9,$3,$4,$5,$6,$7,$8,$10,$11,$12,$13) RETURNING id`,
        [...baseCols, r.identity!.id, terminal, r.duplicateSimilarity.toFixed(4), input.demoContent ? "demo" : "live", ctx.now()],
      );
    });
    return { submissionId: row!.id, status: terminal, duplicateSimilarity: r.duplicateSimilarity, estimatedEvalSec: 0, depositAtto: "0", feeAtto: "0" };
  }

  // On chain the fee is a $RLO transfer from the creator's wallet to the treasury, checked here.
  const deposit = 0n;
  const depositTx: Hex | null = null;
  const paidTx = r.onchain ? await verifyRloPayment(ctx, s.address, input.txHash, r.feeAtto, "submission fee") : null;

  const id = await tx(ctx.db, async (c) => {
    // Different creators can pass preflight together. Serialize only the final database
    // check and insert. No RPC or model requests run under this lock.
    await c.query("SELECT pg_advisory_xact_lock(64712, 1)");
    const latest = await checkOriginality(c, r.candidate);
    if (latest.blocked) throw new ApiError(409, "CHECK_DUPLICATE", latest.detail + " The previous preflight is stale. Any unused fee transfer can be reused.");
    // One submission at a time per creator, so parallel requests cannot slip past the daily and weekly limits.
    await c.query("SELECT 1 FROM creators WHERE id=$1 FOR UPDATE", [s.creatorId]);
    const recount = await many<{ d: string }>(
      c,
      `SELECT to_char(submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS d FROM submissions WHERE creator_id=$1 AND submitted_at >= $2 AND status IN ${ACTIVE_STATUSES}`,
      [s.creatorId, new Date(ctx.now().getTime() - 8 * 86_400_000)],
    );
    if (!quotaStatus(recount.map((x) => x.d), r.today).allowed) throw new ApiError(429, "CHECK_QUOTA", "you reached the submission limit; try again tomorrow");
    if (r.existing) await c.query("DELETE FROM submissions WHERE id=$1", [r.existing.id]);
    const row = await one<{ id: string }>(
      c,
      `INSERT INTO submissions(campaign_id, creator_id, social_identity_id, platform, external_post_id, canonical_url, content_text, content_hash, posted_at,
          media_urls, has_original_media, embedding, max_similarity, likes_count, reposts_count, replies_count, impressions_count, status,
          submission_hash, used_free_voucher, deposit_atto, deposit_tx_hash, deposit_status, is_thread, replies_sample, media_descriptions, snapshot_source, submitted_at,
          quoted_post_id, reply_to_post_id)
       VALUES ($1,$2,$9,$3,$4,$5,$6,$7,$8,$10,$11,$12::vector,$13,$14,$15,$16,$17,'evaluating',$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29) RETURNING id`,
      [
        ...baseCols,
        r.identity!.id,
        JSON.stringify(r.post.mediaUrls),
        r.post.hasOriginalMedia,
        toVector(r.embedding),
        latest.similarity.toFixed(4),
        r.post.engagement.likes,
        r.post.engagement.reposts,
        r.post.engagement.replies,
        r.post.engagement.impressions,
        submissionHash,
        r.quote.usesFreeVoucher,
        deposit.toString(),
        depositTx,
        deposit > 0n ? "held" : "none",
        r.post.isThread,
        JSON.stringify(r.post.repliesSample),
        JSON.stringify(r.post.mediaDescriptions),
        input.demoContent ? "demo" : "live",
        ctx.now(),
        r.post.quotedPostId ?? null,
        r.post.replyToPostId ?? null,
      ],
    );
    await chargeRlo(c, s.creatorId, r.feeAtto, "submission_fee", row!.id, paidTx);
    await c.query("UPDATE submissions SET fee_atto=$2 WHERE id=$1", [row!.id, r.feeAtto.toString()]);
    // Check-in & submit are merged for beginners (blueprint §2.1).
    await applyCheckinTx(c, s.creatorId, r.today, "auto_via_submit", 0n, null, { balance: true, onchain: r.onchain });
    return row!.id;
  }).catch((e) => {
    // The same post submitted twice at once: the second insert hits the unique key.
    if ((e as { code?: string }).code === "23505") throw new ApiError(409, "CHECK_NEW", "this post was already submitted");
    throw e;
  });
  return { submissionId: id, status: "evaluating", duplicateSimilarity: r.duplicateSimilarity, estimatedEvalSec: 20, depositAtto: deposit.toString(), feeAtto: r.feeAtto.toString() };
}

export async function getSubmission(ctx: Ctx, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, "NOT_FOUND", "submission not found");
  const s = await one<Record<string, unknown>>(
    ctx.db,
    `SELECT s.*, c.rialo_address, c.display_name, si.handle, cp.slug AS campaign_slug, cp.title AS campaign_title,
       (SELECT onchain_tx_hash FROM rlo_ledger WHERE submission_id=s.id AND tx_type='submission_fee' LIMIT 1) AS fee_tx,
       (SELECT row_to_json(d) FROM (SELECT id, status, resolution_notes, created_at FROM disputes WHERE submission_id=s.id ORDER BY created_at DESC LIMIT 1) d) AS dispute
     FROM submissions s JOIN creators c ON c.id=s.creator_id JOIN social_identities si ON si.id=s.social_identity_id
     LEFT JOIN campaigns cp ON cp.id=s.campaign_id WHERE s.id=$1`,
    [id],
  );
  if (!s) throw new ApiError(404, "NOT_FOUND", "submission not found");
  const evals = await many<Record<string, unknown>>(ctx.db, "SELECT * FROM ai_evaluations WHERE submission_id=$1 ORDER BY round_number, created_at", [id]);
  const gates = (s.gate_scores as number[] | null) ?? null;
  return {
    id: s.id,
    status: s.status,
    platform: s.platform,
    canonicalUrl: s.canonical_url,
    text: s.content_text,
    author: { address: s.rialo_address, handle: s.handle },
    campaign: s.campaign_slug ? { slug: s.campaign_slug, title: s.campaign_title } : null,
    postedAt: s.posted_at,
    submittedAt: s.submitted_at,
    scoredAt: s.scored_at,
    gates,
    mGate: Number(s.m_gate),
    qQual: Number(s.q_qual),
    qEng: Number(s.q_eng),
    quality: s.ep_score === null ? null : { ep: Number(s.ep_score), tq: Number(s.tq_score), me: Number(s.me_score), qr: Number(s.reply_quality) },
    finalPoints: Number(s.final_points),
    basePoints: s.base_points === null || s.base_points === undefined ? Number(s.final_points) : Number(s.base_points),
    walletBoost: Number(s.wallet_boost ?? 1),
    engagement: { likes: s.likes_count, reposts: s.reposts_count, replies: s.replies_count, impressions: s.impressions_count, refreshed: s.engagement_refreshed },
    duplicateSimilarity: s.max_similarity === null ? null : Number(s.max_similarity),
    slopFlags: s.slop_flags,
    escalationReasons: s.escalation_reasons,
    qualitySpread: s.quality_spread === null ? null : Number(s.quality_spread),
    deposit: { atto: String(s.deposit_atto), feeAtto: String(s.fee_atto ?? 0), feeTx: (s.fee_tx as string | null) ?? null, status: s.deposit_status, usedFreeVoucher: s.used_free_voucher, depositTx: s.deposit_tx_hash, settleTx: s.settle_tx_hash },
    snapshotSource: s.snapshot_source,
    contentHash: s.content_hash,
    submissionHash: s.submission_hash,
    dispute: s.dispute ?? null,
    disputeDeadline: s.scored_at ? new Date((s.scored_at as Date).getTime() + 48 * 3_600_000).toISOString() : null,
    explainer: buildExplainer(s, evals),
    modelEvaluations: evals.map((e) => ({
      round: e.round_number,
      provider: e.model_provider,
      modelId: e.model_id,
      promptVersion: e.prompt_version,
      scores: {
        gates: [e.g_alignment, e.g_accuracy, e.g_compliance, e.g_originality],
        ep: Number(e.ep_score),
        tq: Number(e.tq_score),
        me: Number(e.me_score),
        qr: Number(e.qr_score),
      },
      slopFlags: e.slop_flags,
      reasoning: e.reasoning_json,
      responseHash: e.response_hash,
      latencyMs: e.latency_ms,
    })),
  };
}

export async function listMySubmissions(ctx: Ctx, s: Session) {
  return many(
    ctx.db,
    `SELECT s.id, s.platform, s.canonical_url, left(s.content_text, 160) AS excerpt, s.status, s.final_points::float AS points, s.gate_scores,
        s.deposit_atto::text AS deposit_atto, s.deposit_status, s.used_free_voucher, s.submitted_at, s.scored_at, cp.title AS campaign_title
     FROM submissions s LEFT JOIN campaigns cp ON cp.id=s.campaign_id WHERE s.creator_id=$1 ORDER BY s.submitted_at DESC LIMIT 50`,
    [s.creatorId],
  );
}

/** Engagement can be refreshed once, from 72 hours after posting until 7 days after the post was scored. */
const REFRESH_WINDOW_MS = 7 * 86_400_000;

export async function refreshEngagement(ctx: Ctx, s: Session, id: string, body: { txHash?: Hex; demoEngagement?: Partial<DemoContent> }) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, "NOT_FOUND", "submission not found");
  const row = await one<Record<string, unknown>>(ctx.db, "SELECT * FROM submissions WHERE id=$1 AND creator_id=$2", [id, s.creatorId]);
  if (!row) throw new ApiError(404, "NOT_FOUND", "submission not found");
  if (!["scored", "finalized"].includes(row.status as string)) throw new ApiError(409, "NOT_SCORED", "only posts that passed can be refreshed");
  if (row.engagement_refreshed) throw new ApiError(409, "ALREADY_REFRESHED", "engagement can be refreshed once per post");
  const lastDay = new Date((row.scored_at as Date).getTime() + REFRESH_WINDOW_MS);
  if (ctx.now() > lastDay) throw new ApiError(409, "REFRESH_CLOSED", `engagement could be refreshed until ${lastDay.toISOString()}, 7 days after scoring`);
  const readyAt = new Date((row.posted_at as Date).getTime() + 72 * 3_600_000);
  if (ctx.now() < readyAt) throw new ApiError(409, "TOO_EARLY", `you can refresh from ${readyAt.toISOString()}`, { readyAt: readyAt.toISOString() });

  const creator = (await one<{ current_tier: number }>(ctx.db, "SELECT current_tier FROM creators WHERE id=$1", [s.creatorId]))!;
  const fee = refreshFee(creator.current_tier);
  let feeTx: Hex | null = null;
  if (fee > 0n && onchainRlo(ctx)) feeTx = await verifyRloPayment(ctx, s.address, body.txHash, fee, "refresh fee");

  let eng: { likes: number; reposts: number; replies: number; impressions: number };
  if (row.snapshot_source === "demo") {
    if (!ctx.cfg.demoMode) throw new ApiError(403, "DEMO_DISABLED", "demo mode is off");
    const d = body.demoEngagement ?? {};
    eng = { likes: d.likes ?? (row.likes_count as number), reposts: d.reposts ?? (row.reposts_count as number), replies: d.replies ?? (row.replies_count as number), impressions: d.impressions ?? (row.impressions_count as number) };
  } else {
    const post = await snapshot(ctx, row.canonical_url as string, null, null);
    eng = post.engagement;
  }
  // only count growth, never shrink
  eng = {
    likes: Math.max(eng.likes, row.likes_count as number),
    reposts: Math.max(eng.reposts, row.reposts_count as number),
    replies: Math.max(eng.replies, row.replies_count as number),
    impressions: Math.max(eng.impressions, row.impressions_count as number),
  };
  const prev = Number(row.final_points);
  const newQEng = qEng(eng, Number(row.reply_quality));
  // The post keeps the wallet boost it was scored with.
  const boost = Number(row.wallet_boost ?? 1);
  const candidateBase = submissionPoints(Number(row.m_gate), Number(row.q_qual), newQEng);
  const candidate = candidateBase * boost;
  const delta = Math.max(0, candidate - prev);
  await tx(ctx.db, async (c) => {
    // Once per post, even when two refreshes arrive together: the loser rolls back, fee included.
    const done = await c.query(
      `UPDATE submissions SET likes_count=$2, reposts_count=$3, replies_count=$4, impressions_count=$5, q_eng=$6, final_points=$7,
         engagement_refreshed=TRUE, refresh_baseline_points=$8, base_points=$9 WHERE id=$1 AND NOT engagement_refreshed`,
      [id, eng.likes, eng.reposts, eng.replies, eng.impressions, newQEng.toFixed(4), (prev + delta).toFixed(4), prev.toFixed(4), ((prev + delta) / boost).toFixed(4)],
    );
    if (!done.rowCount) throw new ApiError(409, "ALREADY_REFRESHED", "engagement can be refreshed once per post");
    await chargeRlo(c, s.creatorId, fee, "engagement_refresh_fee", id, feeTx);
  });
  return { submissionId: id, prevPoints: prev, newPoints: prev + delta, deltaPoints: delta, feeAtto: fee.toString() };
}
