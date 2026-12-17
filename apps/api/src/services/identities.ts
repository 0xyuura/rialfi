import { randomBytes } from "node:crypto";
import { AdapterError, isEnabledPlatform, type Hex, type SocialPlatform } from "@rialfi/core";
import { ApiError, type Ctx } from "../context";
import { many, one } from "../db";
import { platformIdHash } from "../chain";
import type { Session } from "./auth";

export function assertPlatform(p: string): SocialPlatform {
  if (!isEnabledPlatform(p)) throw new ApiError(400, "INVALID_PLATFORM", "RialFi links X accounts only");
  return p as SocialPlatform;
}

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
function code() {
  const b = randomBytes(6);
  return "RIALFI-" + Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join("");
}

export const CHALLENGE_HOWTO: Record<SocialPlatform, string> = {
  x_manual: "X accounts connect by signing in with X.",
  bluesky: "Add this code to your Bluesky bio, then press Verify. You can remove it afterwards.",
  farcaster: "Add this wallet to Verified Addresses in your Farcaster account, then press Verify.",
  threads: "Threads connects through Meta login. Coming in phase 1.1.",
};

export async function createChallenge(ctx: Ctx, s: Session, platform: SocialPlatform) {
  const challengeCode = code();
  const expiresAt = new Date(ctx.now().getTime() + 30 * 60_000);
  await ctx.db.query("INSERT INTO identity_challenges(creator_id, platform, challenge_code, expires_at) VALUES ($1,$2,$3,$4)", [s.creatorId, platform, challengeCode, expiresAt]);
  return { platform, challengeCode, expiresAt: expiresAt.toISOString(), howTo: CHALLENGE_HOWTO[platform] };
}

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
 * The older code-and-post route. X accounts now link through X sign-in only, so for X this route is
 * left for local demos (ALLOW_DEMO_IDENTITY), and an account linked here never counts on the board.
 */
export async function verifyIdentity(ctx: Ctx, s: Session, body: { platform: SocialPlatform; handle: string; proofUrl?: string; accessToken?: string; demo?: boolean }) {
  if (body.platform === "x_manual" && !(body.demo && ctx.cfg.allowDemoIdentity))
    throw new ApiError(410, "USE_X_SIGN_IN", "X accounts connect by signing in with X");
  const ch = await one<{ id: string; challenge_code: string }>(
    ctx.db,
    "SELECT id, challenge_code FROM identity_challenges WHERE creator_id=$1 AND platform=$2 AND consumed_at IS NULL AND expires_at > $3 ORDER BY created_at DESC LIMIT 1",
    [s.creatorId, body.platform, ctx.now()],
  );
  if (!ch) throw new ApiError(400, "NO_CHALLENGE", "request a verification code first");

  let proof;
  if (body.demo) {
    if (!ctx.cfg.demoMode || !ctx.cfg.allowDemoIdentity) throw new ApiError(403, "DEMO_DISABLED", "demo accounts are off on this server");
    const handle = body.handle.replace(/^@/, "");
    proof = { verified: true, platformUserId: `demo:${handle.toLowerCase()}`, handle, proofMethod: "demo_unverified", evidenceHash: platformIdHash(body.platform, `demo:${ch.challenge_code}`) };
  } else try {
    proof = await ctx.adapters[body.platform].verifyProofOfControl(
      { challengeCode: ch.challenge_code, handle: body.handle, proofUrl: body.proofUrl, walletAddress: s.address },
      { accessToken: body.accessToken },
    );
  } catch (e) {
    if (e instanceof AdapterError) throw new ApiError(e.code === "UNAVAILABLE" ? 501 : 422, e.code, e.message);
    throw e;
  }
  if (!proof.verified) throw new ApiError(422, "PROOF_FAILED", proof.reason ?? "verification failed");
  const out = await linkIdentity(ctx, s.creatorId, s.address, body.platform, { ...proof, evidenceHash: proof.evidenceHash as Hex });
  await ctx.db.query("UPDATE identity_challenges SET consumed_at=NOW() WHERE id=$1", [ch.id]);
  return out;
}

export async function listIdentities(ctx: Ctx, creatorId: string) {
  return many<{ id: string; platform: SocialPlatform; handle: string; platform_user_id: string; verified_at: Date; via_x: boolean; display_name: string | null; avatar_url: string | null }>(
    ctx.db,
    `SELECT id, platform, handle, platform_user_id, verified_at, proof_method='${X_OAUTH}' AS via_x, display_name, avatar_url
     FROM social_identities WHERE creator_id=$1 AND is_active ORDER BY verified_at`,
    [creatorId],
  );
}
