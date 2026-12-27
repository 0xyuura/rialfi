import { grantWelcome, onchainRlo } from "./rlo";
import type { Hex, SocialPlatform } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import type { PoolClient } from "pg";
import { many, one, tx } from "../db";
import { platformIdHash } from "../chain";
import type { Session } from "./auth";

export interface LinkProof {
  platformUserId: string;
  handle: string;
  proofMethod: string;
  evidenceHash: Hex;
  displayName?: string | null;
  avatarUrl?: string | null;
  /** From X: the bio and the banner, shown on the RialFi profile. */
  bio?: string | null;
  bannerUrl?: string | null;
}

/** The proof method of an X account authorized on X. Only these accounts count on the board. */
export const X_OAUTH = "x_oauth2";

/** An X account may change wallets once in this many days. The first move is free. */
export const WALLET_MOVE_COOLDOWN_DAYS = 30;
const COOLDOWN_MS = WALLET_MOVE_COOLDOWN_DAYS * 86_400_000;

/** When this X account may next move to another wallet, or null if it may move now. */
export async function nextWalletMove(ctx: Ctx, platform: SocialPlatform, platformUserId: string, address?: string): Promise<Date | null> {
  const last = await one<{ moved_at: Date; reason: string; from_address: string | null }>(
    ctx.db,
    "SELECT moved_at, reason, from_address FROM identity_wallet_moves WHERE platform=$1 AND platform_user_id=$2 ORDER BY moved_at DESC LIMIT 1",
    [platform, platformUserId],
  );
  if (!last) return null;
  // Deleting an account counts as a move, except for the wallet that deleted it coming back.
  if (last.reason === "deleted" && address && last.from_address === address) return null;
  const next = new Date(last.moved_at.getTime() + COOLDOWN_MS);
  return next > ctx.now() ? next : null;
}

/**
 * Stores a proven account for a creator. One X account per creator: linking another retires the old one.
 * An account another wallet linked earlier without X sign-in gives way to the wallet that authorized it on X.
 */
export async function linkIdentity(ctx: Ctx, creatorId: string, address: Hex, platform: SocialPlatform, proof: LinkProof, linkTransaction?: PoolClient) {
  // One account, one link at a time: two wallets finishing Sign in with X for the same account are serialized.
  const persist = async (c:PoolClient) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`identity:${platform}:${proof.platformUserId}`]);
    const owner=await one<{is_suspended:boolean}>(c,"SELECT is_suspended FROM creators WHERE id=$1 FOR UPDATE",[creatorId]);
    if(!owner || owner.is_suspended)throw new ApiError(403,"SUSPENDED","Wallet not available.");
    if(linkTransaction && await one(c,"SELECT 1 FROM social_identities WHERE creator_id=$1 AND platform=$2 AND is_active AND platform_user_id<>$3",[creatorId,platform,proof.platformUserId]))
      throw new ApiError(409,"WALLET_TAKEN","This wallet already has another X account. Choose another wallet.");
    const taken = await one<{ id: string; creator_id: string; proof_method: string; is_active: boolean }>(
      c,
      "SELECT id, creator_id, proof_method, is_active FROM social_identities WHERE platform=$1 AND platform_user_id=$2",
      [platform, proof.platformUserId],
    );
    // An X account that another wallet authorized on X, and that is now free, is moving wallets: once every 30 days.
    let movedFrom: string | null = null;
    // Free because its account was deleted: another wallet still waits out the 30 days.
    if (!taken && proof.proofMethod === X_OAUTH) {
      const next = await nextWalletMove(ctx, platform, proof.platformUserId, address);
      if (next)
        throw new ApiError(429, "WALLET_COOLDOWN", `this X account left a deleted RialFi account in the last ${WALLET_MOVE_COOLDOWN_DAYS} days; it can join another wallet on ${next.toISOString().slice(0, 10)}`, {
          nextMoveAt: next.toISOString(),
        });
    }
    if (taken && taken.creator_id !== creatorId) {
      if (taken.is_active && taken.proof_method === X_OAUTH) throw new ApiError(409, "ALREADY_CLAIMED", "this X account is already connected to another wallet");
      if (taken.proof_method === X_OAUTH) {
        const next = await nextWalletMove(ctx, platform, proof.platformUserId, address);
        if (next)
          throw new ApiError(429, "WALLET_COOLDOWN", `this X account changed wallets in the last ${WALLET_MOVE_COOLDOWN_DAYS} days; it can move again on ${next.toISOString().slice(0, 10)}`, {
            nextMoveAt: next.toISOString(),
          });
        movedFrom = taken.creator_id;
      }
      // Free the key for the authorized owner; the old row stays on record for its posts.
      await c.query("UPDATE social_identities SET is_active=FALSE, platform_user_id=$2 WHERE id=$1", [taken.id, `retired:${taken.id}`]);
    }
    await c.query("UPDATE social_identities SET is_active=FALSE WHERE creator_id=$1 AND platform=$2 AND platform_user_id<>$3 AND is_active", [
      creatorId,
      platform,
      proof.platformUserId,
    ]);

    const idHash = platformIdHash(platform, proof.platformUserId);
    const row = await one<{ id: string }>(
      c,
      `INSERT INTO social_identities(creator_id, platform, platform_user_id, handle, proof_method, proof_hash, verified_at, display_name, avatar_url, bio, banner_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (platform, platform_user_id) DO UPDATE SET handle=EXCLUDED.handle, proof_method=EXCLUDED.proof_method, proof_hash=EXCLUDED.proof_hash,
         verified_at=EXCLUDED.verified_at, display_name=EXCLUDED.display_name, avatar_url=EXCLUDED.avatar_url, bio=EXCLUDED.bio, banner_url=EXCLUDED.banner_url, is_active=TRUE
       WHERE social_identities.creator_id=EXCLUDED.creator_id
       RETURNING id`,
      [
        creatorId,
        platform,
        proof.platformUserId,
        proof.handle,
        proof.proofMethod,
        proof.evidenceHash,
        ctx.now(),
        proof.displayName ?? null,
        proof.avatarUrl ?? null,
        proof.bio ?? null,
        proof.bannerUrl ?? null,
      ],
    );

    // Signed in with X: the profile follows X. Its name replaces the RialFi one, and X's picture and banner
    // show in place of any uploaded earlier (the uploads stay stored, only unlinked from the profile).
    if (row && proof.proofMethod === X_OAUTH)
      await c.query("UPDATE creators SET display_name=$2, avatar_media_id=NULL, cover_media_id=NULL, updated_at=NOW() WHERE id=$1", [creatorId, proof.displayName ?? null]);

    if (movedFrom)
      await c.query("INSERT INTO identity_wallet_moves(platform, platform_user_id, from_creator_id, to_creator_id, moved_at) VALUES ($1,$2,$3,$4,$5)", [
        platform,
        proof.platformUserId,
        movedFrom,
        creatorId,
        ctx.now(),
      ]);

    if (!row) throw new ApiError(409, "ALREADY_CLAIMED", "this X account is already connected to another wallet");

    if (proof.proofMethod===X_OAUTH) {
      await c.query("DELETE FROM community_sessions WHERE member=$1",[proof.platformUserId]);
      await c.query("UPDATE community_members SET handle=$2 WHERE x_id=$1",[proof.platformUserId,proof.handle]);
    }
    // Wallet + X: the welcome $RLO (once per X account and per wallet).
    const welcomeAtto = proof.proofMethod === X_OAUTH ? await grantWelcome(c, creatorId, platform, proof.platformUserId, onchainRlo(ctx)) : 0n;
    return { row, idHash, welcomeAtto };
  };
  const { row, idHash, welcomeAtto } = linkTransaction ? await persist(linkTransaction) : await tx(ctx.db,persist);

  let onchainCalldata: Hex | null = null;
  let attestation: Hex | null = null;
  if (!linkTransaction && ctx.cfg.scorerKey && ctx.cfg.deployment) {
    const a = await ctx.chain.attestIdentity(address, platform, idHash, proof.evidenceHash);
    onchainCalldata = a.calldata;
    attestation = a.signature;
  }
  return { identityId: row!.id, platform, handle: proof.handle, proofHash: proof.evidenceHash, platformIdHash: idHash, attestation, onchainCalldata, welcomeAtto: welcomeAtto.toString() };
}

/**
 * Disconnects the creator's X account. The row stays on record for the posts it scored, the account leaves the
 * leaderboard at the next sync, and another wallet may then sign in with it.
 */
export async function disconnectX(ctx: Ctx, s: Session) {
  const r = await ctx.db.query("UPDATE social_identities SET is_active=FALSE WHERE creator_id=$1 AND platform='x_manual' AND is_active RETURNING handle", [s.creatorId]);
  if (!r.rowCount) throw new ApiError(404, "NO_X", "no X account is connected to this wallet");
  return { disconnected: true, handle: (r.rows[0] as { handle: string }).handle };
}

export async function listIdentities(ctx: Ctx, creatorId: string) {
  return many<{
    id: string;
    platform: SocialPlatform;
    handle: string;
    platform_user_id: string;
    verified_at: Date;
    via_x: boolean;
    display_name: string | null;
    avatar_url: string | null;
    bio: string | null;
    banner_url: string | null;
  }>(
    ctx.db,
    `SELECT id, platform, handle, platform_user_id, verified_at, proof_method='${X_OAUTH}' AS via_x, display_name, avatar_url, bio, banner_url
     FROM social_identities WHERE creator_id=$1 AND is_active ORDER BY verified_at`,
    [creatorId],
  );
}
