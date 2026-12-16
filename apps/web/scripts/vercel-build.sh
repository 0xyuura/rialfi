#!/usr/bin/env bash
# Vercel build (apps/web/vercel.json): migrate and seed the database, then build Next.js.
set -euo pipefail
cd "$(dirname "$0")/../../.."
if [ -z "${DATABASE_URL:-}${POSTGRES_URL:-}" ]; then
  echo "No database connected. In Vercel: Storage, Create Database, Neon, connect it to this project, then redeploy." >&2
  exit 1
fi
pnpm db:migrate
pnpm db:seed
pnpm --filter @rialfi/web build
