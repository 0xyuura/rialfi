import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@rialfi/core"],
  reactStrictMode: true,
  // Type-checking runs separately via `pnpm typecheck` (TypeScript 7 native compiler).
  typescript: { ignoreBuildErrors: true },
};

export default config;
