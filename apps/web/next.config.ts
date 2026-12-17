import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@rialfi/core", "@rialfi/api"],
  reactStrictMode: true,
  // The page was called Ranking until December 2026.
  async redirects() {
    return [{ source: "/ranking", destination: "/leaderboard", permanent: true }];
  },
  // Type-checking runs separately via `pnpm typecheck` (TypeScript 7 native compiler).
  typescript: { ignoreBuildErrors: true },
  env: {
    // On Vercel the API is served by this app under /api. Locally it is a separate server.
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? (process.env.VERCEL ? "/api" : "http://localhost:8787"),
  },
};

export default config;
