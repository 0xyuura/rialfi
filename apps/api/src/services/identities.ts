import { randomBytes } from "node:crypto";
import { AdapterError, SOCIAL_PLATFORMS, type Hex, type SocialPlatform } from "@rialfi/core";
import { ApiError, type Ctx } from "../context.js";
import { many, one } from "../db.js";
import { platformIdHash } from "../chain.js";
import type { Session } from "./auth.js";

export function assertPlatform(p: string): SocialPlatform {
  if (!(SOCIAL_PLATFORMS as readonly string[]).includes(p)) throw new ApiError(400, "INVALID_PLATFORM", "unknown platform");
  return p as SocialPlatform;
}

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
function code() {
  const b = randomBytes(6);
  return "RIALFI-" + Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join("");
}

export const CHALLENGE_HOWTO: Record<SocialPlatform, string> = {
  x_manual: "Post this code publicly from your X account, then paste the link to that post. No X login or API permission needed.",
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

export async function verifyIdentity(ctx: Ctx, s: Session, body: { platform: SocialPlatform; handle: string; proofUrl?: string; accessToken?: string; demo?: boolean }) {
  const ch = await one<{ id: string; challenge_code: string }>(
    ctx.db,
    "SELECT id, challenge_code FROM identity_challenges WHERE creator_id=$1 AND platform=$2 AND consumed_at IS NULL AND expires_at > $3 ORDER BY created_at DESC LIMIT 1",
    [s.creatorId, body.platform, ctx.now()],
  );
  if (!ch) throw new ApiError(400, "NO_CHALLENGE", "request a verification code first");

  let proof;
  if (body.demo) {
    if (!ctx.cfg.demoMode) throw new ApiError(403, "DEMO_DISABLED", "demo mode is off on this server");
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

  const taken = await one<{ creator_id: string }>(ctx.db, "SELECT creator_id FROM social_identities WHERE platform=$1 AND platform_user_id=$2", [body.platform, proof.platformUserId]);
  if (taken && taken.creator_id !== s.creatorId) throw new ApiError(409, "ALREADY_CLAIMED", "this account is already linked to another wallet");

  const idHash = platformIdHash(body.platform, proof.platformUserId);
  const row = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO social_identities(creator_id, platform, platform_user_id, handle, proof_method, proof_hash, verified_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (platform, platform_user_id) DO UPDATE SET handle=EXCLUDED.handle, proof_hash=EXCLUDED.proof_hash, verified_at=EXCLUDED.verified_at, is_active=TRUE
     RETURNING id`,
    [s.creatorId, body.platform, proof.platformUserId, proof.handle, proof.proofMethod, proof.evidenceHash, ctx.now()],
  );
  await ctx.db.query("UPDATE identity_challenges SET consumed_at=NOW() WHERE id=$1", [ch.id]);

  let onchainCalldata: Hex | null = null;
  let attestation: Hex | null = null;
  if (ctx.cfg.scorerKey && ctx.cfg.deployment) {
    const a = await ctx.chain.attestIdentity(s.address, body.platform, idHash, proof.evidenceHash);
    onchainCalldata = a.calldata;
    attestation = a.signature;
  }
  return { identityId: row!.id, platform: body.platform, handle: proof.handle, proofHash: proof.evidenceHash, platformIdHash: idHash, attestation, onchainCalldata };
}

export async function listIdentities(ctx: Ctx, creatorId: string) {
  return many<{ id: string; platform: SocialPlatform; handle: string; platform_user_id: string; verified_at: Date }>(
    ctx.db,
    "SELECT id, platform, handle, platform_user_id, verified_at FROM social_identities WHERE creator_id=$1 AND is_active ORDER BY verified_at",
    [creatorId],
  );
}
