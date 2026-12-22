import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? (process.env.VERCEL ? "/api" : "http://localhost:8787");
const dev = process.env.NODE_ENV !== "production";

/**
 * Contract addresses pinned into the web build (contracts/deployments/<chainId>.json). The browser checks
 * every wallet request against these, so a tampered API response cannot point a wallet at another contract.
 */
function pinnedContracts(): Record<string, Record<string, string | number>> {
  const out: Record<string, Record<string, string | number>> = {};
  // The build runs in apps/web (monorepo) or at the repo root.
  const dir = [path.resolve(process.cwd(), "../../contracts/deployments"), path.resolve(process.cwd(), "contracts/deployments")].find((d) => fs.existsSync(d)) ?? "";
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!/^\d+\.json$/.test(f)) continue;
      const d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as Record<string, string | number>;
      out[String(d.chainId)] = d;
    }
  } catch {
    /* no deployments folder in this checkout */
  }
  // A hosted deployment also names its live contracts; the committed file for the same chain wins.
  try {
    const live = process.env.DEPLOYMENT_JSON?.trim() ? (JSON.parse(process.env.DEPLOYMENT_JSON) as Record<string, string | number>) : null;
    if (live?.chainId) {
      const pinned = out[String(live.chainId)];
      if (!pinned) out[String(live.chainId)] = live;
      else
        for (const [k, v] of Object.entries(live))
          if (typeof v === "string" && typeof pinned[k] === "string" && v.toLowerCase() !== (pinned[k] as string).toLowerCase())
            console.warn(`[pinned contracts] DEPLOYMENT_JSON ${k} ${v} differs from contracts/deployments: the committed address is pinned`);
    }
  } catch {
    console.warn("[pinned contracts] DEPLOYMENT_JSON is not valid JSON");
  }
  return out;
}

const origin = (u: string | undefined) => {
  try {
    return u && /^https?:\/\//.test(u) ? new URL(u).origin : null;
  } catch {
    return null;
  }
};

const WC = ["https://*.walletconnect.org", "https://*.walletconnect.com", "https://*.reown.com", "https://*.web3modal.org", "https://*.web3modal.com"];

/** What a RialFi page may load and talk to. Anything else (an injected script's exfiltration, a framing site) is refused. */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline' https://fonts.reown.com",
  `img-src 'self' data: blob: https://pbs.twimg.com https://abs.twimg.com ${WC.join(" ")} ${origin(API_URL) ?? ""}`,
  "font-src 'self' data: https://fonts.reown.com",
  [
    "connect-src 'self'",
    origin(API_URL),
    origin(process.env.RPC_URL),
    "https://sepolia.base.org",
    ...WC,
    "wss://*.walletconnect.org",
    "wss://*.walletconnect.com",
    dev ? "ws://localhost:* http://127.0.0.1:*" : null,
  ]
    .filter(Boolean)
    .join(" "),
  "frame-src https://verify.walletconnect.org https://verify.walletconnect.com https://secure.walletconnect.org https://secure-mobile.walletconnect.org https://secure-mobile.walletconnect.com",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(dev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=()" },
  // Wallet popups (Coinbase Wallet, WalletConnect) open in their own windows and must be able to reply.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const config: NextConfig = {
  transpilePackages: ["@rialfi/core", "@rialfi/api"],
  reactStrictMode: true,
  poweredByHeader: false,
  // The page was called Ranking until December 2026.
  async redirects() {
    return [{ source: "/ranking", destination: "/leaderboard", permanent: true }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Type-checking runs separately via `pnpm typecheck` (TypeScript 7 native compiler).
  typescript: { ignoreBuildErrors: true },
  env: {
    // On Vercel the API is served by this app under /api. Locally it is a separate server.
    NEXT_PUBLIC_API_URL: API_URL,
    NEXT_PUBLIC_PINNED_CONTRACTS: JSON.stringify(pinnedContracts()),
  },
};

export default config;
