export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787";

export class ApiErr extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> | null,
  ) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;

/*
 * The session is an HttpOnly cookie set by the API at sign-in: page scripts never see the token, so an
 * injected script cannot copy it out. Every request sends the cookie with `credentials: "include"`.
 */
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"), headers, credentials: opts.auth === false ? "omit" : "include", body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  } catch {
    throw new ApiErr(0, "NETWORK", "Cannot reach the RialFi server. Check that the API is running.", null);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json?.error ?? {};
    if (res.status === 401 && e.code === "UNAUTHENTICATED") onUnauthorized?.();
    throw new ApiErr(res.status, e.code ?? "HTTP_" + res.status, e.message ?? "Something went wrong", e.details ?? null);
  }
  return json as T;
}

/** Absolute URL for an image the API returns: an upload path (`/v1/media/…`) or an X profile picture URL. */
export const mediaSrc = (path: string | null | undefined) => (!path ? null : /^https:\/\//.test(path) ? path : `${API_URL}${path}`);

/** Uploads a profile image the browser has already resized; the API checks its real type and size. */
export async function uploadImage(kind: "avatar" | "cover", blob: Blob): Promise<{ kind: string; url: string | null }> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/creators/me/media/${kind}`, { method: "PUT", headers: { "content-type": blob.type }, credentials: "include", body: blob });
  } catch {
    throw new ApiErr(0, "NETWORK", "Cannot reach the RialFi server. Check that the API is running.", null);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json?.error ?? {};
    throw new ApiErr(res.status, e.code ?? "HTTP_" + res.status, e.message ?? "Upload failed", e.details ?? null);
  }
  return json;
}

/* ---- response shapes used by the UI ---- */

export interface RuntimeConfig {
  demoMode: boolean;
  walletConnectProjectId: string | null;
  /** Sign in with X is set up (the server has an X client id). */
  xSignIn: boolean;
  /** "balance": $RLO is the in-app balance (no chain). "onchain": the $RLO token on a connected chain. */
  rloMode: "onchain" | "balance";
  /** In-app balance rules: amounts in atto-$RLO, check-in reward range in whole $RLO. */
  rloBalance?: { welcomeGrant: string; checkinRewardMin: number; checkinRewardMax: number; submitFee: string };
  panelMode: "live" | "heuristic" | "unavailable";
  panelModels: Array<{ provider: string; modelId: string }>;
  faucet: boolean;
  chain: (Record<string, string | number> & { chainId: number; rpcUrl: string | null }) | null;
  rlo: Record<string, string>;
  platforms: string[];
  tiers: Array<{ id: number; name: string; topPct: number | null; perks: string }>;
}

export interface NextTier {
  nextTier: number | null;
  nextName: string | null;
  /** Rank to reach for the next tier (null when the next step is getting a first post scored). */
  targetRank: number | null;
  /** Points of the creator holding that rank now; matching them shares the rank. */
  pointsNeeded: number;
}

export interface RankEntry {
  rank: number;
  /** Places gained (+) or lost (−) since the previous sync; null when there is nothing to compare. */
  change?: number | null;
  isNew?: boolean;
  prevTier?: number | null;
  address: string;
  displayName: string | null;
  xHandle: string | null;
  avatarUrl?: string | null;
  tier: number;
  tierName: string;
  totalPoints: number;
  posts: number;
  smartEngagement: number;
  mindshareBps: number;
}

/** All-time figures right now; rank and tier follow at the next 6-hour sync. */
export interface LiveStanding {
  points: number;
  scoredPosts: number;
  smartEngagement: number;
  mindshareBps: number;
}

/** A creator's leaf in one published standings snapshot. */
export interface SnapshotEntry {
  merkleRoot: string;
  asOf: string;
  finalized: boolean;
  mindshareBps: number;
  rank: number;
  points: number;
  tier: number;
}

export interface SnapshotView {
  merkleRoot: string;
  asOf: string;
  status: "proposed" | "challenged" | "finalized" | "voided";
  totalCreators: number;
  challengeDeadline: string;
  finalizedAt: string | null;
  manifestCid: string;
  proposeTx: string | null;
}

/** GET /v1/snapshots/status: the newest standings snapshot, the newest final one, and all-time totals. */
export interface SnapshotStatus {
  intervalHours: number;
  challengeHours: number;
  latest: SnapshotView | null;
  latestFinalized: SnapshotView | null;
  scoredPosts: number;
  activeCreators: number;
}

/** The 6-hour leaderboard sync the board is showing. */
export interface SyncInfo {
  intervalHours: number;
  syncedAt: string;
  cutoffAt: string;
  nextSyncAt: string;
}

/** Rank and tier as of the latest sync; points live. */
export interface Standing {
  rank: number;
  ranked: number;
  tier?: number;
  tierName?: string;
  totalPoints: number;
  syncedPoints?: number;
  change?: number | null;
  isNew?: boolean;
  sync?: SyncInfo;
  next: NextTier;
}

export interface Ranking {
  ranked: number;
  sync: SyncInfo;
  movement: { compared: boolean; up: number; down: number; new: number; tierUps: number };
  pending: { livePoints: number; syncedPoints: number } | null;
  tiers: Array<{ id: number; name: string; topPct: number | null; perks: string; cutoffRank: number | null }>;
  smartEngagement: { tierWeight: number[]; kindWeight: { quote: number; reply: number }; mindshareWeight: number };
  entries: RankEntry[];
  me: RankEntry | null;
}

export interface EngagementRow {
  id: string;
  kind: "quote" | "reply";
  weight: number;
  engager_tier: number;
  engager_post_url: string;
  excerpt: string;
  source: "logged" | "submission";
  created_at: string;
  other_address: string;
  other_name: string | null;
  other_handle: string | null;
}

export interface MyEngagements {
  score: number;
  mindshareBps: number;
  loggedToday: number;
  dailyCap: number;
  given: EngagementRow[];
  received: EngagementRow[];
}

export interface CheckinStatus {
  checkedInToday: boolean;
  todayMode: "free_sig" | "rlo_boosted" | "auto_via_submit" | null;
  currentStreak: number;
  bestStreak: number;
  restDayAvailable: boolean;
  todayDiscountPct: number;
  freeSubmitVouchers: number;
  calendar7d: Array<{ day: string; status: "checked" | "boosted" | "rest" | "missed" | "today" | "upcoming" | "before" }>;
  utcDay: string;
  utcDayIndex: number;
  signMessage: string;
  boostedStakeAtto: string;
  /** Daily $RLO reward (in-app balance only; needs wallet + X). */
  reward?: { enabled: boolean; eligible: boolean; minRlo: number; maxRlo: number; todayAtto: string };
}

export interface Me {
  address: string;
  displayName: string | null;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  /** From X, refreshed at each Sign in with X. */
  bio?: string | null;
  repScore: number;
  tier: number;
  tierName: string;
  perks: string | null;
  ranking: Standing;
  pointsFrom?: { quality: number; engagement: number };
  pillars: { social: number; onchain: number; trust: number };
  /** The newest published standings snapshot that includes this creator, and the newest final one (what the Passport uses). */
  snapshot: SnapshotEntry | null;
  finalSnapshot: SnapshotEntry | null;
  live: LiveStanding;
  identities: Array<{ id: string; platform: string; handle: string; verified_at: string; via_x: boolean; display_name: string | null; avatar_url: string | null }>;
  /** Signed in with X: only these accounts count on the board. */
  xAuthorized: boolean;
  xName: string | null;
  /** The X account may change wallets once every cooldownDays; nextMoveAt is null when it may move now. */
  walletMove?: { cooldownDays: number; nextMoveAt: string | null };
  memberNumber: number | null;
  scoredPosts: number;
  memberSince: string;
  checkin: CheckinStatus;
  rlo: { netAtto: string; heldAtto: string; slashedAtto: string; refundedAtto: string; depositedAtto: string; mode: string; balanceAtto?: string | null; incomingAtto?: string; earnedAtto?: string; spentAtto?: string };
  onboarding: { walletConnected: boolean; identityLinked: boolean; firstSubmission: boolean };
}

export interface CampaignCard {
  id: string;
  slug: string;
  /** The library topic this campaign is a run of: meet-rex-2 is the second run of meet-rex. */
  topic: string;
  title: string;
  teaser: string;
  rewardMode: string;
  benefitLabel: string;
  difficulty: "beginner" | "intermediate" | "builder";
  minTier: number;
  allowedPlatforms: string[];
  status: string;
  startsAt: string;
  endsAt: string;
  accessGateId: string | null;
  validSubmissions: number;
  participants: number;
  /** Items on the campaign's checklist: what a post has to include. */
  taskCount: number;
}

export interface Explainer {
  headline: string;
  summary: string;
  gates: Array<{ key: string; label: string; score: number; verdict: string; reason: string }>;
  quality: Array<{ key: string; label: string; score: number; max: number; word?: string }>;
  engagement?: { qEng: number; word?: string; replyQuality: number };
  /** A passing post's points, split into what its quality earned (judged once) and what its engagement earned (can still grow). */
  points?: { total: number; quality: number; engagement: number; base?: number; walletBoost?: number };
  panel?: { models: number; escalated: boolean; spread: number | null };
  tips: string[];
}

export interface SubmissionDetail {
  id: string;
  status: string;
  platform: string;
  canonicalUrl: string;
  text: string;
  campaign: { slug: string; title: string } | null;
  submittedAt: string;
  scoredAt: string | null;
  finalPoints: number;
  /** Points before the wallet boost, and the boost the post was scored with (1 = none). */
  basePoints?: number;
  walletBoost?: number;
  deposit: { atto: string; feeAtto?: string; feeTx?: string | null; status: string; usedFreeVoucher: boolean; depositTx: string | null; settleTx: string | null };
  engagement: { likes: number; reposts: number; replies: number; impressions: number; refreshed: boolean };
  dispute: { id: string; status: string; resolution_notes: string | null } | null;
  disputeDeadline: string | null;
  explainer: Explainer;
  modelEvaluations: Array<{ round: number; provider: string; modelId: string; scores: { gates: number[]; ep: number; tq: number; me: number }; reasoning: Record<string, string> }>;
}

export interface CircleMember {
  address: string;
  displayName: string | null;
  xHandle: string | null;
  avatarUrl?: string | null;
  tier: number;
  tierName: string;
  totalPoints: number;
}

export interface Circle {
  rank: number;
  lead: { address: string; displayName: string | null; xHandle: string | null };
  size: number;
  links: number;
  interactions: number;
  totalPoints: number;
  members: CircleMember[];
}

export interface Circles {
  circles: Circle[];
  mine: Circle | null;
  linkedCreators: number;
}

export type WalletRepKey = "ethTx" | "baseTx" | "balance" | "ens" | "bothChains";

/** On-chain wallet score (Ethereum + Base mainnet) and the boost it gives new posts. Read once per UTC day. */
export interface WalletReputation {
  available: boolean;
  score: number;
  maxScore: number;
  boost: number;
  maxBoost: number;
  next?: { min: number; boost: number } | null;
  bands: Array<{ min: number; boost: number }>;
  parts?: Array<{ key: WalletRepKey; points: number; max: number; reading: string }>;
  day?: string;
  readAt?: string;
  /** Today's read failed, so the last good score is shown. */
  stale?: boolean;
  nextRefreshAt: string;
  /** Points the boost has added across this creator's posts. */
  extraPoints: number;
}

/** A creator's public profile: GET /v1/profiles/:address-or-handle. */
export interface Profile {
  address: string;
  displayName: string | null;
  xHandle: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  /** From X, refreshed at each Sign in with X. */
  bio?: string | null;
  tier: number;
  tierName: string;
  perks: string | null;
  ranking: Standing;
  pointsFrom?: { quality: number; engagement: number };
  live: LiveStanding;
  xAuthorized: boolean;
  xName: string | null;
  memberNumber: number | null;
  scoredPosts: number;
  memberSince: string;
  walletReputation?: WalletReputation;
  posts: Array<{ id: string; url: string; excerpt: string; points: number; scored_at: string | null; campaign_slug: string | null; campaign_title: string | null }>;
}

/** Where a creator's profile lives: their X handle when linked, else their address. */
export const profileHref = (c: { xHandle?: string | null; address: string }) => `/u/${c.xHandle ?? c.address}`;

/** A creator's leaf and Merkle proof in one snapshot ("latest" = the newest final one), shaped for the contracts. */
export async function snapshotProof(root: string, address: string) {
  const p = await api<{
    merkleRoot: `0x${string}`;
    leaf: { asOf: number; creator: `0x${string}`; repTotal: number; repSocial: number; repOnchain: number; repTrust: number; tier: number; mindshareBps: number; pointsScaled: string };
    proof: `0x${string}`[];
  }>(`/v1/snapshots/${root}/proof/${address}`);
  return { merkleRoot: p.merkleRoot, proof: p.proof, leaf: { ...p.leaf, asOf: BigInt(p.leaf.asOf), pointsScaled: BigInt(p.leaf.pointsScaled) } };
}
