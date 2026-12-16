import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@rialfi/core", "@rialfi/api"],
  reactStrictMode: true,
  // Type-checking runs separately via `pnpm typecheck` (TypeScript 7 native compiler).
  typescript: { ignoreBuildErrors: true },
  env: {
    // On Vercel the API is served by this app under /api. Locally it is a separate server.
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? (process.env.VERCEL ? "/api" : "http://localhost:8787"),
  },
};

export default config;
