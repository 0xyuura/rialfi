import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { Hex } from "@rialfi/core";

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, "../../..");

// Local env files (apps/api/.env, .env.local, e.g. written by `chain:local`). Real env vars win.
// Tests never load them, and neither does a Vercel deployment, which is configured in its dashboard only.
if (!process.env.VITEST && !process.env.VERCEL) {
  for (const f of [".env.local", ".env"]) {
    const p = path.join(REPO_ROOT, "apps/api", f);
    if (existsSync(p)) process.loadEnvFile(p);
  }
}

function bool(v: string | undefined, d = false) {
  if (v === undefined || v === "") return d;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

export interface Deployment {
  chainId: number;
  RloToken: Hex;
  IdentityRegistry: Hex;
  ScoreRoot: Hex;
  ReputationPassport: Hex;
  AccessGate: Hex;
  CampaignVault: Hex;
  DisputeModule: Hex;
  DailyCheckIn: Hex;
  SubmissionFeeEscrow: Hex;
  /** Where $RLO fees are paid and grants are paid from (defaults to the scorer key). */
  Treasury?: Hex;
}

function loadDeployment(): Deployment | null {
  // A hosted deployment passes the addresses inline, since the contracts folder is not bundled.
  const inline = process.env.DEPLOYMENT_JSON?.trim();
  if (inline) return JSON.parse(inline) as Deployment;
  const file = process.env.DEPLOYMENT_FILE ?? (process.env.CHAIN_ID ? path.join(REPO_ROOT, "contracts/deployments", `${process.env.CHAIN_ID}.json`) : "");
  if (!file || !existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8")) as Deployment;
}

export interface Config {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  /** How long a wallet sign-in lasts before the wallet has to sign again. */
  sessionTtlHours: number;
  adminToken: string;
  corsOrigin: string;
  /** Allows `demoContent` snapshots instead of live platform fetches (local demos / offline dev). */
  demoMode: boolean;
  /** Public WalletConnect (Reown) project id; it ships to browsers, so it is not a secret. */
  walletConnectProjectId: string | null;
  /** Without a chain, record $RLO deposits as simulated ledger entries (dev only). */
  allowSimulatedRlo: boolean;
  /** Use the deterministic heuristic panel when provider keys are missing (dev only). */
  allowHeuristicPanel: boolean;
  rpcUrl: string | null;
  /** Mainnet nodes the wallet reputation score reads (public RPC by default; any archive or keyed node works too). */
  walletRep: { ethRpcUrl: string; baseRpcUrl: string; enabled: boolean };
  scorerKey: Hex | null;
  deployment: Deployment | null;
  faucetEnabled: boolean;
  farcasterHubUrl: string | undefined;
  /** Sign in with X (OAuth 2.0 + PKCE). Without a client id the Connect X button says it is not set up. */
  x: {
    clientId: string | null;
    /** Only for a confidential ("Web App") client; a public ("Native App") client has none. */
    clientSecret: string | null;
    /** Must equal the callback URL registered on the X app. Derived from the request when unset. */
    redirectUri: string | null;
    authorizeUrl: string;
    apiBase: string;
  };
  /** Where the API is mounted below its origin ("/api" inside the Next app on Vercel, "" locally). */
  apiPathPrefix: string;
  /** The web app's origin, for the redirect back after X sign-in. Derived from the request when unset. */
  appOrigin: string | null;
  /** Lets local demos link an X username without X; such accounts never count on the board. */
  defaultKnowledgeBase: string;
  workerIntervalMs: number;
  models: {
    anthropic: string;
    google: string;
    openai: string;
    escalationAnthropic: string;
    escalationGoogle: string;
  };
}

export const DEFAULT_KB = `Rialo (@RialoHQ) is "the real-world blockchain", built by Subzero Labs (rialo.io).
Rialo VM runs RISC-V programs and is compatible with SVM programs and tooling. REX (Rialo Extended Execution) is its confidential computation layer, which runs alongside public execution.
Rialo has native web and API calls; for high-value data it adds validator-attested data feeds that prove where the data came from and that the computation on it ran correctly.
Rialo has reactive (conditional) transactions: predicates stored onchain are evaluated by validators at the end of each block, and the linked transaction runs when one becomes true, with no keeper bots.
Do not reward claims about price, token launch dates, or partnerships that are not in this knowledge base.`;

export function loadConfig(env = process.env): Config {
  return {
    port: Number(env.PORT ?? 8787),
    // Vercel's Neon integration sets DATABASE_URL; some Postgres integrations set POSTGRES_URL instead.
    databaseUrl: env.DATABASE_URL ?? env.POSTGRES_URL ?? "postgres://postgres@localhost:5432/rialfi",
    jwtSecret: env.JWT_SECRET ?? "dev-only-insecure-jwt-secret-change-me",
    sessionTtlHours: Math.min(Math.max(Number(env.SESSION_TTL_HOURS) || 12, 1), 24 * 30),
    adminToken: env.ADMIN_TOKEN ?? "dev-admin",
    corsOrigin: env.CORS_ORIGIN ?? "http://localhost:3000",
    demoMode: bool(env.DEMO_MODE, false),
    walletConnectProjectId: env.WALLETCONNECT_PROJECT_ID?.trim() || null,
    allowSimulatedRlo: bool(env.ALLOW_SIMULATED_RLO, false),
    allowHeuristicPanel: bool(env.ALLOW_HEURISTIC_PANEL, false),
    rpcUrl: env.RPC_URL ?? null,
    walletRep: {
      ethRpcUrl: env.ETH_MAINNET_RPC_URL?.trim() || "https://ethereum-rpc.publicnode.com",
      baseRpcUrl: env.BASE_MAINNET_RPC_URL?.trim() || "https://base-rpc.publicnode.com",
      enabled: bool(env.WALLET_REP, true),
    },
    scorerKey: (env.SCORER_PRIVATE_KEY as Hex | undefined) ?? null,
    deployment: loadDeployment(),
    faucetEnabled: bool(env.DEV_FAUCET, false),
    farcasterHubUrl: env.FARCASTER_HUB_URL,
    x: {
      clientId: env.X_CLIENT_ID?.trim() || null,
      clientSecret: env.X_CLIENT_SECRET?.trim() || null,
      redirectUri: env.X_REDIRECT_URI?.trim() || null,
      authorizeUrl: env.X_OAUTH_AUTHORIZE_URL ?? "https://x.com/i/oauth2/authorize",
      apiBase: env.X_API_BASE ?? "https://api.x.com",
    },
    apiPathPrefix: env.API_PATH_PREFIX ?? "",
    appOrigin: env.APP_ORIGIN?.trim() || null,
    defaultKnowledgeBase: env.DEFAULT_KB ?? DEFAULT_KB,
    workerIntervalMs: Number(env.WORKER_INTERVAL_MS ?? 3000),
    models: {
      anthropic: env.PANEL_MODEL_ANTHROPIC ?? "claude-sonnet-5-5",
      google: env.PANEL_MODEL_GOOGLE ?? "gemini-2.5-pro",
      openai: env.PANEL_MODEL_OPENAI ?? "gpt-5",
      escalationAnthropic: env.ESCALATION_MODEL_ANTHROPIC ?? "claude-opus-5-5",
      escalationGoogle: env.ESCALATION_MODEL_GOOGLE ?? "gemini-2.5-flash",
    },
  };
}
