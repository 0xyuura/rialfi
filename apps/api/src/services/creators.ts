import { ensureWelcome, pendingPayouts, spendableRlo } from "./rlo";
import { getAddress, isAddress } from "viem";
import { ONE_RLO, TIERS, pointsSplit, tierName, type Hex } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one } from "../db";
import type { Session } from "./auth";
import { checkinStatus } from "./checkin";
import { WALLET_MOVE_COOLDOWN_DAYS, X_OAUTH, listIdentities, nextWalletMove } from "./identities";
import { COUNTED } from "./epoch-close";
import { epochIdAt } from "./epochs";
import { liveMindshare, standing } from "./tiers";
import { mediaUrl } from "./media";

async function creatorByAddress(ctx: Ctx, raw: string) {
  if (!isAddress(raw)) throw new ApiError(400, "INVALID_ADDRESS", "wallet address is not valid");
  const c = await one<Record<string, unknown>>(ctx.db, "SELECT * FROM creators WHERE rialo_address=$1", [getAddress(raw)]);
  if (!c) throw new ApiError(404, "NOT_FOUND", "creator not registered");
  return c;
}

async function latestScore(ctx: Ctx, creatorId: string) {
  return one<Record<string, unknown>>(
    ctx.db,
    `SELECT es.epoch_id, es.rep_total, es.rep_social, es.rep_onchain, es.rep_trust, es.tier, es.mindshare_bps, es.rank_in_epoch, es.raw_epoch_points::float AS points,
        e.is_finalized, e.merkle_root
     FROM epoch_scores es JOIN epochs e ON e.epoch_id=es.epoch_id WHERE es.creator_id=$1 ORDER BY es.epoch_id DESC LIMIT 1`,
    [creatorId],
  );
}

async function profile(ctx: Ctx, c: Record<string, unknown>) {
  const id = c.id as string;
  const score = await latestScore(ctx, id);
  const rep = c.current_rep_score as number;
  const epochId = epochIdAt(ctx, ctx.now());
  const [live, rank, mindshare, posts] = await Promise.all([
    one<{ pts: number; n: number }>(
      ctx.db,
      "SELECT COALESCE(SUM(final_points),0)::float AS pts, COUNT(*)::int AS n FROM submissions WHERE creator_id=$1 AND epoch_id=$2 AND status IN ('scored','disputed','finalized')",
      [id, epochId],
    ),
    standing(ctx, id),
    liveMindshare(ctx.db, epochId),
    many<{ p: number; q: number; e: number }>(
      ctx.db,
      `SELECT final_points::float8 AS p, q_qual::float8 AS q, q_eng::float8 AS e FROM submissions WHERE creator_id=$1 AND status IN ${COUNTED}`,
      [id],
    ),
  ]);
  // Where the all-time points came from: each post's points split into what its quality and its engagement earned.
  const split = posts.reduce(
    (acc, r) => {
      const x = pointsSplit(r.p, r.q, r.e);
      return { quality: acc.quality + x.quality, engagement: acc.engagement + x.engagement };
    },
    { quality: 0, engagement: 0 },
  );
  const tier = rank.tier;
  const ms = mindshare.get(id);
  const [identities, joined] = await Promise.all([
    listIdentities(ctx, id),
    one<{ n: number }>(
      ctx.db,
      "SELECT COUNT(*)::int AS n FROM creators o, creators me WHERE me.id=$1 AND (o.created_at < me.created_at OR (o.created_at = me.created_at AND o.id <= me.id))",
      [id],
    ),
  ]);
  const x = identities.find((i) => i.platform === "x_manual");
  return {
    address: c.rialo_address,
    displayName: c.display_name,
    avatarUrl: mediaUrl(c.avatar_media_id as string | null) ?? x?.avatar_url ?? null,
    coverUrl: mediaUrl(c.cover_media_id as string | null) ?? x?.banner_url ?? null,
    /** From X, refreshed at each Sign in with X. */
    bio: x?.bio ?? null,
    repScore: rep,
    tier,
    tierName: tierName(tier),
    perks: TIERS.find((t) => t.id === tier)?.perks ?? null,
    ranking: { rank: rank.rank, ranked: rank.ranked, totalPoints: rank.totalPoints, syncedPoints: rank.syncedPoints, change: rank.change, isNew: rank.isNew, sync: rank.sync, next: rank.next },
    pointsFrom: { quality: Math.round(split.quality * 10) / 10, engagement: Math.round(split.engagement * 10) / 10 },
    pillars: score ? { social: score.rep_social, onchain: score.rep_onchain, trust: score.rep_trust } : { social: 0, onchain: 0, trust: 0 },
    latestEpoch: score
      ? { epochId: score.epoch_id, mindshareBps: score.mindshare_bps, rank: score.rank_in_epoch, points: score.points, finalized: score.is_finalized }
      : null,
    currentEpoch: {
      epochId,
      provisionalPoints: live?.pts ?? 0,
      scoredPosts: live?.n ?? 0,
      smartEngagement: ms?.smartEngagement ?? 0,
      mindshareBps: ms?.mindshareBps ?? 0,
    },
    identities,
    /** Signed in with X: the only accounts that count on the board. */
    xAuthorized: Boolean(x?.via_x),
    xName: x?.display_name ?? null,
    /** The order this wallet registered in: #1 is the first creator on RialFi. */
    memberNumber: joined?.n ?? null,
    /** Scored posts, all time. */
    scoredPosts: posts.length,
    memberSince: c.created_at,
  };
}

export async function me(ctx: Ctx, s: Session) {
  const c = (await one<Record<string, unknown>>(ctx.db, "SELECT * FROM creators WHERE id=$1", [s.creatorId]))!;
  // Creators who had wallet + X before the welcome grant existed get it here, once.
  await ensureWelcome(ctx, s.creatorId);
  const [p, checkin, balance] = await Promise.all([profile(ctx, c), checkinStatus(ctx, s), ledgerSummary(ctx, s.creatorId)]);
  // When the connected X account may next move to another wallet (null: it may move now).
  const x = await one<{ platform_user_id: string }>(
    ctx.db,
    `SELECT platform_user_id FROM social_identities WHERE creator_id=$1 AND platform='x_manual' AND is_active AND proof_method='${X_OAUTH}' ORDER BY verified_at DESC LIMIT 1`,
    [s.creatorId],
  );
  const next = x ? await nextWalletMove(ctx, "x_manual", x.platform_user_id) : null;
  const walletMove = { cooldownDays: WALLET_MOVE_COOLDOWN_DAYS, nextMoveAt: next?.toISOString() ?? null };
  return { ...p, checkin, rlo: balance, walletMove, onboarding: { walletConnected: true, identityLinked: p.identities.length > 0, firstSubmission: Boolean(await one(ctx.db, "SELECT 1 FROM submissions WHERE creator_id=$1 LIMIT 1", [s.creatorId])) } };
}

export async function updateMe(ctx: Ctx, s: Session, body: { displayName?: string; referrer?: string }) {
  if (body.displayName !== undefined) {
    const name = cleanDisplayName(body.displayName);
    await ctx.db.query("UPDATE creators SET display_name=$2, updated_at=NOW() WHERE id=$1", [s.creatorId, name]);
  }
  if (body.referrer) {
    const ref = await creatorByAddress(ctx, body.referrer);
    if (ref.id === s.creatorId) throw new ApiError(400, "SELF_REFERRAL", "you cannot refer yourself");
    await ctx.db.query("UPDATE creators SET referrer_id=$2 WHERE id=$1 AND referrer_id IS NULL", [s.creatorId, ref.id]);
  }
  return { ok: true };
}

/**
 * A display name is 2 to 32 letters, digits, spaces and . _ - ' in any script. Empty clears it.
 * "@" is refused so a name can never pass for someone's X handle.
 */
export function cleanDisplayName(raw: unknown): string | null {
  if (typeof raw !== "string") throw new ApiError(400, "INVALID_NAME", "display name must be text");
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!name) return null;
  if (name.length < 2 || name.length > 32) throw new ApiError(400, "INVALID_NAME", "display name must be 2 to 32 characters");
  if (!/^[\p{L}\p{M}\p{N} ._'-]+$/u.test(name)) throw new ApiError(400, "INVALID_NAME", "use letters, numbers, spaces and . _ - ' only");
  return name;
}

/** Public profile by wallet address or linked X handle (with or without @). */
export async function publicProfile(ctx: Ctx, key: string) {
  let address = key;
  if (!isAddress(key)) {
    const handle = key.replace(/^@/, "");
    if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) throw new ApiError(404, "NOT_FOUND", "no creator with that name");
    const hit = await one<{ address: string }>(
      ctx.db,
      `SELECT c.rialo_address AS address FROM social_identities si JOIN creators c ON c.id=si.creator_id
       WHERE si.platform='x_manual' AND si.is_active AND lower(si.handle)=lower($1) ORDER BY si.verified_at DESC LIMIT 1`,
      [handle],
    );
    if (!hit) throw new ApiError(404, "NOT_FOUND", "no creator with that name");
    address = hit.address;
  }
  const c = await creatorByAddress(ctx, address);
  if (c.is_suspended) throw new ApiError(404, "NOT_FOUND", "no creator with that name");
  const p = await profile(ctx, c);
  const posts = await many(
    ctx.db,
    `SELECT s.id, s.canonical_url AS url, left(s.content_text, 180) AS excerpt, s.final_points::float AS points, s.scored_at,
        cp.slug AS campaign_slug, cp.title AS campaign_title
     FROM submissions s LEFT JOIN campaigns cp ON cp.id=s.campaign_id
     WHERE s.creator_id=$1 AND s.status IN ${COUNTED} ORDER BY s.scored_at DESC NULLS LAST LIMIT 20`,
    [c.id],
  );
  const { identities, ...rest } = p;
  const x = identities.find((i: { platform: string }) => i.platform === "x_manual") as { handle: string } | undefined;
  return { ...rest, xHandle: x?.handle ?? null, posts };
}

export async function publicCreator(ctx: Ctx, address: string) {
  const c = await creatorByAddress(ctx, address);
  if (c.is_suspended) throw new ApiError(404, "NOT_FOUND", "creator not found");
  const p = await profile(ctx, c);
  const history = await many(
    ctx.db,
    `SELECT s.id, s.platform, s.canonical_url, left(s.content_text, 140) AS excerpt, s.status, s.final_points::float AS points, s.scored_at
     FROM submissions s WHERE s.creator_id=$1 AND s.status IN ('scored','finalized','gate_failed','disputed') ORDER BY s.submitted_at DESC LIMIT 20`,
    [c.id],
  );
  const epochs = await many(ctx.db, "SELECT epoch_id, rep_total, tier, mindshare_bps, rank_in_epoch FROM epoch_scores WHERE creator_id=$1 ORDER BY epoch_id DESC LIMIT 12", [c.id]);
  return { ...p, history, epochs };
}

export async function epochProof(ctx: Ctx, epochId: number, address: string) {
  const c = await creatorByAddress(ctx, address);
  const r = await one<Record<string, unknown>>(
    ctx.db,
    `SELECT es.*, e.merkle_root, e.is_finalized, e.challenge_deadline, e.ipfs_manifest_cid FROM epoch_scores es JOIN epochs e ON e.epoch_id=es.epoch_id
     WHERE es.epoch_id=$1 AND es.creator_id=$2 AND e.proposed_at IS NOT NULL`,
    [epochId, c.id],
  );
  if (!r) throw new ApiError(404, "NOT_FOUND", "no final score for this epoch yet");
  return {
    epochId,
    merkleRoot: r.merkle_root,
    finalized: r.is_finalized,
    challengeDeadline: r.challenge_deadline,
    manifestCid: r.ipfs_manifest_cid,
    leaf: {
      epochId,
      creator: c.rialo_address,
      repTotal: r.rep_total,
      repSocial: r.rep_social,
      repOnchain: r.rep_onchain,
      repTrust: r.rep_trust,
      tier: r.tier,
      mindshareBps: r.mindshare_bps,
      epochPointsScaled: BigInt(Math.round(Number(r.raw_epoch_points) * 1_000_000)).toString(),
    },
    leafHash: r.merkle_leaf_hash,
    proof: r.merkle_proof,
    passportAddress: ctx.chain.deployment?.ReputationPassport ?? null,
  };
}

/* ---------------- $RLO ledger ---------------- */

export async function ledgerSummary(ctx: Ctx, creatorId: string) {
  const r = await one<Record<string, string>>(
    ctx.db,
    `SELECT COALESCE(SUM(amount_atto),0)::text AS net,
       COALESCE(SUM(-amount_atto) FILTER (WHERE tx_type IN ('submission_deposit','checkin_deposit','dispute_bond')),0)::text AS deposited,
       COALESCE(SUM(amount_atto) FILTER (WHERE tx_type IN ('submission_pass_refund','checkin_milestone_refund','dispute_refund')),0)::text AS refunded,
       COALESCE(SUM(-amount_atto) FILTER (WHERE tx_type='engagement_refresh_fee'),0)::text AS fees,
       COALESCE(SUM(amount_atto) FILTER (WHERE tx_type IN ('welcome_grant','checkin_reward','dispute_refund')),0)::text AS earned,
       COALESCE(SUM(-amount_atto) FILTER (WHERE tx_type IN ('submission_fee','engagement_refresh_fee','dispute_bond')),0)::text AS spent
     FROM rlo_ledger WHERE creator_id=$1`,
    [creatorId],
  );
  const slashed = await one<{ n: number; atto: string }>(
    ctx.db,
    "SELECT COUNT(*)::int AS n, COALESCE(SUM(deposit_atto),0)::text AS atto FROM submissions WHERE creator_id=$1 AND deposit_status='slashed'",
    [creatorId],
  );
  const held = await one<{ atto: string }>(ctx.db, "SELECT COALESCE(SUM(deposit_atto),0)::text AS atto FROM submissions WHERE creator_id=$1 AND deposit_status='held'", [creatorId]);
  // On chain the wallet holds the $RLO; grants and rewards not sent yet are "on the way".
  const onchain = ctx.chain.enabled;
  const address = onchain ? (await one<{ a: Hex }>(ctx.db, "SELECT rialo_address AS a FROM creators WHERE id=$1", [creatorId]))?.a : null;
  const wallet = onchain && address ? await spendableRlo(ctx, creatorId, address).catch(() => null) : null;
  return {
    netAtto: r!.net,
    depositedAtto: r!.deposited,
    refundedAtto: r!.refunded,
    feesAtto: r!.fees,
    heldAtto: held!.atto,
    slashedAtto: slashed!.atto,
    slashedCount: slashed!.n,
    mode: onchain ? "onchain" : "balance",
    /** On chain: the wallet's token balance (null when the network could not be read). */
    balanceAtto: onchain ? (wallet?.toString() ?? null) : r!.net,
    incomingAtto: onchain ? (await pendingPayouts(ctx.db, creatorId)).toString() : "0",
    chainId: ctx.chain.deployment?.chainId ?? null,
    earnedAtto: r!.earned,
    spentAtto: r!.spent,
    tokenAddress: ctx.chain.deployment?.RloToken ?? null,
  };
}

export async function ledger(ctx: Ctx, s: Session) {
  const entries = await many(
    ctx.db,
    `SELECT l.id, l.tx_type, l.amount_atto::text AS amount_atto, COALESCE(l.onchain_tx_hash, p.tx_hash) AS onchain_tx_hash, p.status AS payout_status,
       l.created_at, l.submission_id, left(sub.content_text, 80) AS excerpt
     FROM rlo_ledger l LEFT JOIN submissions sub ON sub.id=l.submission_id LEFT JOIN rlo_payouts p ON p.ledger_id=l.id
     WHERE l.creator_id=$1 ORDER BY l.created_at DESC LIMIT 100`,
    [s.creatorId],
  );
  return { summary: await ledgerSummary(ctx, s.creatorId), entries };
}

/* ---------------- Access gates ---------------- */

export async function listGates(ctx: Ctx) {
  return many(
    ctx.db,
    `SELECT g.gate_id::text AS gate_id, g.name, g.partner_address, g.min_tier, g.min_rep_score, g.min_mindshare_bps, g.required_epoch_id, g.max_claims, g.claimed_count, g.is_active,
       (SELECT slug FROM campaigns c WHERE c.access_gate_id=g.gate_id LIMIT 1) AS campaign_slug
     FROM access_gates g WHERE g.is_active ORDER BY g.min_tier, g.gate_id`,
  );
}

export async function checkGate(ctx: Ctx, gateId: string, address: string) {
  if (!/^\d{1,18}$/.test(gateId)) throw new ApiError(404, "NOT_FOUND", "access gate not found");
  const g = await one<Record<string, unknown>>(ctx.db, "SELECT * FROM access_gates WHERE gate_id=$1", [gateId]);
  if (!g) throw new ApiError(404, "NOT_FOUND", "access gate not found");
  const c = await creatorByAddress(ctx, address).catch(() => null);
  const missing: Array<{ key: string; label: string; have: number; need: number }> = [];
  const tier = (c?.current_tier as number) ?? 0;
  const rep = (c?.current_rep_score as number) ?? 0;
  if (tier < (g.min_tier as number)) missing.push({ key: "tier", label: `Tier ${tierName(g.min_tier as number)} or higher`, have: tier, need: g.min_tier as number });
  if (rep < (g.min_rep_score as number)) missing.push({ key: "rep", label: `Reputation score ${g.min_rep_score} or more`, have: rep, need: g.min_rep_score as number });
  let mindshare = 0;
  if ((g.min_mindshare_bps as number) > 0 || g.required_epoch_id) {
    const ep = g.required_epoch_id as number | null;
    const s = c
      ? await one<{ mindshare_bps: number; is_finalized: boolean }>(
          ctx.db,
          `SELECT es.mindshare_bps, e.is_finalized FROM epoch_scores es JOIN epochs e ON e.epoch_id=es.epoch_id WHERE es.creator_id=$1 ${ep ? "AND es.epoch_id=$2" : ""} AND e.is_finalized ORDER BY es.epoch_id DESC LIMIT 1`,
          ep ? [c.id, ep] : [c.id],
        )
      : null;
    mindshare = s?.mindshare_bps ?? 0;
    if (!s) missing.push({ key: "epoch", label: ep ? `A final score in epoch ${ep}` : "A score in a finalized epoch", have: 0, need: 1 });
    if (mindshare < (g.min_mindshare_bps as number)) missing.push({ key: "mindshare", label: `Mindshare of ${((g.min_mindshare_bps as number) / 10_000).toFixed(2)}% or more`, have: mindshare, need: g.min_mindshare_bps as number });
  }
  const claimed = c ? Boolean(await one(ctx.db, "SELECT 1 FROM access_gate_claims WHERE gate_id=$1 AND creator_id=$2", [gateId, c.id])) : false;
  const full = g.max_claims !== null && (g.claimed_count as number) >= (g.max_claims as number);
  if (!g.is_active) missing.push({ key: "inactive", label: "Gate is paused", have: 0, need: 1 });
  if (full && !claimed) missing.push({ key: "full", label: "All spots taken", have: g.claimed_count as number, need: g.max_claims as number });
  return {
    gateId,
    name: g.name,
    eligible: missing.length === 0,
    alreadyClaimed: claimed,
    missingRequirements: missing,
    spotsLeft: g.max_claims === null ? null : Math.max(0, (g.max_claims as number) - (g.claimed_count as number)),
    needsProof: (g.min_mindshare_bps as number) > 0 || Boolean(g.required_epoch_id),
    contract: ctx.chain.deployment?.AccessGate ?? null,
  };
}

export async function claimGate(ctx: Ctx, s: Session, gateId: string, body: { txHash?: Hex }) {
  const chk = await checkGate(ctx, gateId, s.address);
  if (chk.alreadyClaimed) return { gateId, claimed: true, alreadyClaimed: true };
  let txHash: Hex | null = null;
  if (ctx.chain.enabled) {
    // The claim itself is an on-chain tx from the user's wallet (AccessGate checks the soulbound passport).
    if (!(await ctx.chain.hasAccess(BigInt(gateId), s.address))) throw new ApiError(409, "NOT_GRANTED_ONCHAIN", "on-chain claim not found: send the claimAccessSpot transaction first");
    txHash = body.txHash ?? null;
  } else if (!chk.eligible) {
    throw new ApiError(403, "NOT_ELIGIBLE", "requirements not met", { missingRequirements: chk.missingRequirements });
  }
  const r = await one(
    ctx.db,
    `WITH upd AS (UPDATE access_gates SET claimed_count=claimed_count+1 WHERE gate_id=$1 AND (max_claims IS NULL OR claimed_count < max_claims) RETURNING gate_id)
     INSERT INTO access_gate_claims(gate_id, creator_id, onchain_tx_hash) SELECT gate_id, $2, $3 FROM upd ON CONFLICT DO NOTHING RETURNING gate_id`,
    [gateId, s.creatorId, txHash],
  );
  if (!r) throw new ApiError(409, "NO_SPOTS", "all spots taken");
  return { gateId, claimed: true, onchainTxHash: txHash };
}

export async function myGateClaims(ctx: Ctx, s: Session) {
  return many(
    ctx.db,
    "SELECT c.gate_id::text AS gate_id, g.name, c.claimed_at, c.onchain_tx_hash FROM access_gate_claims c JOIN access_gates g ON g.gate_id=c.gate_id WHERE c.creator_id=$1 ORDER BY c.claimed_at DESC",
    [s.creatorId],
  );
}

/* ---------------- Dev faucet ---------------- */

export async function faucet(ctx: Ctx, s: Session) {
  if (!ctx.cfg.faucetEnabled) throw new ApiError(404, "NOT_FOUND", "faucet is off");
  // The in-app balance is earned (welcome grant, check-ins), never handed out.
  if (!ctx.chain.enabled) throw new ApiError(404, "NOT_FOUND", "the faucet is only for an on-chain test network");
  const txs = await ctx.chain.faucet(s.address, 50n * ONE_RLO, 10n ** 16n);
  return { simulated: false, rloAtto: (50n * ONE_RLO).toString(), txs };
}
