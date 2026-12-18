import type { Hex, SocialPlatform } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one } from "../db";
import { platformIdHash } from "../chain";
import type { Session } from "./auth";

export interface LinkProof {
  platformUserId: string;
  handle: string;
  proofMethod: string;
  evidenceHash: Hex;
  displayName?: string | null;
  avatarUrl?: string | null;
}

/** The proof method of an X account authorized on X. Only these accounts count on the board. */
export const X_OAUTH = "x_oauth2";

/**
 * Stores a proven account for a creator. One X account per creator: linking another retires the old one.
 * An account another wallet linked earlier without X sign-in gives way to the wallet that authorized it on X.
 */
export async function linkIdentity(ctx: Ctx, creatorId: string, address: Hex, platform: SocialPlatform, proof: LinkProof) {
  const taken = await one<{ id: string; creator_id: string; proof_method: string; is_active: boolean }>(
    ctx.db,
    "SELECT id, creator_id, proof_method, is_active FROM social_identities WHERE platform=$1 AND platform_user_id=$2",
    [platform, proof.platformUserId],
  );
  if (taken && taken.creator_id !== creatorId) {
    if (taken.is_active && taken.proof_method === X_OAUTH) throw new ApiError(409, "ALREADY_CLAIMED", "this X account is already connected to another wallet");
    // Free the key for the authorized owner; the old row stays on record for its posts.
    await ctx.db.query("UPDATE social_identities SET is_active=FALSE, platform_user_id=$2 WHERE id=$1", [taken.id, `retired:${taken.id}`]);
  }
  await ctx.db.query("UPDATE social_identities SET is_active=FALSE WHERE creator_id=$1 AND platform=$2 AND platform_user_id<>$3 AND is_active", [
    creatorId,
    platform,
    proof.platformUserId,
  ]);

  const idHash = platformIdHash(platform, proof.platformUserId);
  const row = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO social_identities(creator_id, platform, platform_user_id, handle, proof_method, proof_hash, verified_at, display_name, avatar_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (platform, platform_user_id) DO UPDATE SET handle=EXCLUDED.handle, proof_method=EXCLUDED.proof_method, proof_hash=EXCLUDED.proof_hash,
       verified_at=EXCLUDED.verified_at, display_name=EXCLUDED.display_name, avatar_url=EXCLUDED.avatar_url, is_active=TRUE
     RETURNING id`,
    [creatorId, platform, proof.platformUserId, proof.handle, proof.proofMethod, proof.evidenceHash, ctx.now(), proof.displayName ?? null, proof.avatarUrl ?? null],
  );

  let onchainCalldata: Hex | null = null;
  let attestation: Hex | null = null;
  if (ctx.cfg.scorerKey && ctx.cfg.deployment) {
    const a = await ctx.chain.attestIdentity(address, platform, idHash, proof.evidenceHash);
    onchainCalldata = a.calldata;
    attestation = a.signature;
  }
  return { identityId: row!.id, platform, handle: proof.handle, proofHash: proof.evidenceHash, platformIdHash: idHash, attestation, onchainCalldata };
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
  return many<{ id: string; platform: SocialPlatform; handle: string; platform_user_id: string; verified_at: Date; via_x: boolean; display_name: string | null; avatar_url: string | null }>(
    ctx.db,
    `SELECT id, platform, handle, platform_user_id, verified_at, proof_method='${X_OAUTH}' AS via_x, display_name, avatar_url
     FROM social_identities WHERE creator_id=$1 AND is_active ORDER BY verified_at`,
    [creatorId],
  );
}
