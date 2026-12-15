import { randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { getAddress, isAddress, verifyMessage } from "viem";
import type { Hex } from "@rialfi/core";
import { ApiError, type Ctx } from "../context.js";
import { one, tx } from "../db.js";

export interface Session {
  creatorId: string;
  address: Hex;
}

export function loginMessage(address: string, nonce: string, issuedAt: string) {
  return `RialFi wants you to sign in with your Rialo wallet:\n${address}\n\nSign in to RialFi. This request will not trigger a transaction or cost any fees.\n\nNonce: ${nonce}\nIssued At: ${issuedAt}`;
}

export async function createNonce(ctx: Ctx, rawAddress: string) {
  if (!isAddress(rawAddress)) throw new ApiError(400, "INVALID_ADDRESS", "wallet address is not valid");
  const address = getAddress(rawAddress);
  const nonce = randomBytes(16).toString("hex");
  const issued = ctx.now();
  const expiresAt = new Date(issued.getTime() + 10 * 60_000);
  const message = loginMessage(address, nonce, issued.toISOString());
  await ctx.db.query("INSERT INTO auth_nonces(nonce, rialo_address, message, expires_at) VALUES ($1,$2,$3,$4)", [nonce, address, message, expiresAt]);
  return { nonce, message, expiresAt: expiresAt.toISOString() };
}

const secret = (ctx: Ctx) => new TextEncoder().encode(ctx.cfg.jwtSecret);

export async function verifyLogin(ctx: Ctx, rawAddress: string, nonce: string, signature: Hex) {
  if (!isAddress(rawAddress)) throw new ApiError(400, "INVALID_ADDRESS", "wallet address is not valid");
  const address = getAddress(rawAddress);
  const row = await one<{ message: string; expires_at: Date; used_at: Date | null; rialo_address: string }>(ctx.db, "SELECT * FROM auth_nonces WHERE nonce=$1", [nonce]);
  if (!row || row.rialo_address !== address || row.used_at || row.expires_at < ctx.now()) throw new ApiError(401, "NONCE_INVALID", "sign-in request expired, try again");
  const ok = await verifyMessage({ address, message: row.message, signature }).catch(() => false);
  if (!ok) throw new ApiError(401, "BAD_SIGNATURE", "wallet signature is not valid");

  const creator = await tx(ctx.db, async (c) => {
    await c.query("UPDATE auth_nonces SET used_at=NOW() WHERE nonce=$1", [nonce]);
    const cr = await one<{ id: string; display_name: string | null; current_tier: number; current_rep_score: number }>(
      c,
      `INSERT INTO creators(rialo_address) VALUES ($1)
       ON CONFLICT (rialo_address) DO UPDATE SET updated_at = NOW()
       RETURNING id, display_name, current_tier, current_rep_score`,
      [address],
    );
    await c.query("INSERT INTO creator_streaks(creator_id) VALUES ($1) ON CONFLICT DO NOTHING", [cr!.id]);
    return cr!;
  });

  const accessToken = await new SignJWT({ addr: address })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(creator.id)
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secret(ctx));
  return { accessToken, creator: { id: creator.id, address, displayName: creator.display_name, tier: creator.current_tier, repScore: creator.current_rep_score } };
}

export async function sessionFromHeader(ctx: Ctx, header: string | undefined): Promise<Session> {
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) throw new ApiError(401, "UNAUTHENTICATED", "connect your wallet first");
  try {
    const { payload } = await jwtVerify(token, secret(ctx));
    return { creatorId: payload.sub!, address: payload.addr as Hex };
  } catch {
    throw new ApiError(401, "UNAUTHENTICATED", "session expired, connect again");
  }
}
