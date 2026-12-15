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

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setToken(t: string | null) {
  token = t;
}
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (token && opts.auth !== false) headers.authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"), headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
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

/* ---- response shapes used by the UI ---- */

export interface RuntimeConfig {
  demoMode: boolean;
  rloMode: "onchain" | "simulated" | "unavailable";
  panelMode: "live" | "heuristic";
  panelModels: Array<{ provider: string; modelId: string }>;
  faucet: boolean;
  chain: (Record<string, string | number> & { chainId: number; rpcUrl: string | null }) | null;
  rlo: Record<string, string>;
  tiers: Array<{ id: number; name: string; minScore: number | null; perks: string }>;
}

export interface CheckinStatus {
  checkedInToday: boolean;
  todayMode: "free_sig" | "rlo_boosted" | "auto_via_submit" | null;
  currentStreak: number;
  bestStreak: number;
  restDayAvailable: boolean;
  todayDiscountPct: number;
  freeSubmitVouchers: number;
  calendar7d: Array<{ day: string; status: "checked" | "boosted" | "rest" | "missed" | "today" | "upcoming" }>;
  utcDay: string;
  utcDayIndex: number;
  signMessage: string;
  boostedStakeAtto: string;
}

export interface Me {
  address: string;
  displayName: string | null;
  repScore: number;
  tier: number;
  tierName: string;
  perks: string | null;
  progress: { next: number | null; nextName: string | null; remaining: number; pct: number };
  pillars: { social: number; onchain: number; trust: number };
  latestEpoch: { epochId: number; mindshareBps: number; rank: number; points: number; finalized: boolean } | null;
  currentEpoch: { epochId: number; provisionalPoints: number; scoredPosts: number };
  identities: Array<{ id: string; platform: string; handle: string; verified_at: string }>;
  checkin: CheckinStatus;
  rlo: { netAtto: string; heldAtto: string; slashedAtto: string; refundedAtto: string; depositedAtto: string; mode: string };
  onboarding: { walletConnected: boolean; identityLinked: boolean; firstSubmission: boolean };
}

export interface CampaignCard {
  id: string;
  slug: string;
  title: string;
  teaser: string;
  rewardMode: string;
  benefitLabel: string;
  difficulty: "beginner" | "intermediate" | "builder";
  minTier: number;
  allowedPlatforms: string[];
  status: string;
  endsAt: string;
  accessGateId: string | null;
  validSubmissions: number;
  participants: number;
}

export interface Explainer {
  headline: string;
  summary: string;
  gates: Array<{ key: string; label: string; score: number; verdict: string; reason: string }>;
  quality: Array<{ key: string; label: string; score: number; max: number }>;
  engagement?: { qEng: number; replyQuality: number };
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
  deposit: { atto: string; status: string; usedFreeVoucher: boolean; depositTx: string | null; settleTx: string | null };
  engagement: { likes: number; reposts: number; replies: number; impressions: number; refreshed: boolean };
  dispute: { id: string; status: string; resolution_notes: string | null } | null;
  disputeDeadline: string | null;
  epochId?: number;
  explainer: Explainer;
  modelEvaluations: Array<{ round: number; provider: string; modelId: string; scores: { gates: number[]; ep: number; tq: number; me: number }; reasoning: Record<string, string> }>;
}
