/** Shared domain types for RialFi (mirrors docs/rialfi-spec.md §4 and the blueprint §3). */

export const SOCIAL_PLATFORMS = ["x_manual", "bluesky", "farcaster", "threads"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const PLATFORM_LABEL: Record<SocialPlatform, string> = {
  x_manual: "X",
  bluesky: "Bluesky",
  farcaster: "Farcaster",
  threads: "Threads",
};

/** Numeric platform ids used on-chain by IdentityRegistry (uint8). */
export const PLATFORM_ID: Record<SocialPlatform, number> = {
  x_manual: 1,
  bluesky: 2,
  farcaster: 3,
  threads: 4,
};

export type SubmissionStatus =
  | "pending_fetch"
  | "duplicate_rejected"
  | "rate_limited"
  | "evaluating"
  | "escalated"
  | "scored"
  | "gate_failed"
  | "disputed"
  | "finalized"
  | "revoked";

export type CheckinMode = "free_sig" | "rlo_boosted" | "auto_via_submit";

export type RloTxType =
  | "checkin_deposit"
  | "checkin_milestone_refund"
  | "submission_deposit"
  | "submission_pass_refund"
  | "submission_slop_slash"
  | "engagement_refresh_fee"
  | "dispute_bond"
  | "dispute_refund";

export type RewardMode = "reputation_only" | "access_allowlist" | "ecosystem_grant" | "partner_perk";

export type Hex = `0x${string}`;

export interface Engagement {
  likes: number;
  reposts: number;
  replies: number;
  impressions: number;
}

/** Every social channel is normalised into this one shape (spec §1.3). */
export interface CanonicalPost {
  platform: SocialPlatform;
  externalPostId: string;
  canonicalUrl: string;
  authorPlatformUserId: string;
  authorHandle: string;
  text: string;
  postedAt: Date;
  mediaUrls: string[];
  mediaDescriptions: string[];
  hasOriginalMedia: boolean;
  isThread: boolean;
  engagement: Engagement;
  repliesSample: string[];
  /** keccak256 of the normalised snapshot (immutable content hash). */
  contentHash: Hex;
  mentionsRialo: boolean;
}
