#!/usr/bin/env bash
# Run the whole RialFi stack on this machine: Postgres, a local chain, the API and the web app.
#   pnpm local
# Then open http://localhost:3000. Ctrl-C stops everything this script started.
# DEV ONLY: anvil's public test keys, offline heuristic judges, demo post snapshots.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOGS="$ROOT/.local"
mkdir -p "$LOGS"
cd "$ROOT"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

# A port check that needs nothing but Node.
port_open() { node -e "require('net').connect($1,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"; }
wait_port() { for _ in $(seq 1 "${2:-60}"); do port_open "$1" && return 0; sleep 1; done; return 1; }

for bin in node pnpm forge anvil; do
  command -v "$bin" >/dev/null || fail "Missing '$bin'. Needs Node 22+, pnpm 10 and Foundry (https://getfoundry.sh)."
done

PIDS=()
# pnpm starts tsx and next as grandchildren, so stop each started process together with everything under it.
kill_tree() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null); do kill_tree "$child"; done
  kill "$1" 2>/dev/null || true
}
STOPPED=0
cleanup() {
  [ "$STOPPED" = 1 ] && return
  STOPPED=1
  if [ "${#PIDS[@]}" -gt 0 ]; then
    say "Stopping"
    for pid in "${PIDS[@]}"; do kill_tree "$pid"; done
    wait 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

if [ ! -d node_modules ]; then
  say "Installing packages"
  pnpm install
fi

if [ ! -f contracts/lib/forge-std/src/Test.sol ] || [ ! -f contracts/lib/openzeppelin-contracts/contracts/token/ERC20/ERC20.sol ]; then
  fail "contracts/lib is missing forge-std or OpenZeppelin. They ship in the repo; check the clone is complete."
fi

if port_open 5432; then
  say "Postgres: using the server already on port 5432"
else
  command -v docker >/dev/null || fail "Nothing on port 5432 and no Docker. Start PostgreSQL 16 with pgvector, or install Docker."
  say "Postgres: starting pgvector/pgvector:pg16 with Docker"
  docker compose up -d --wait db
fi
export DATABASE_URL="${DATABASE_URL:-postgres://postgres@localhost:5432/rialfi}"

say "Database: migrate"
pnpm --silent db:migrate

if port_open 8545; then
  say "Chain: using the node already on port 8545 (contracts are redeployed)"
else
  say "Chain: starting anvil (log in .local/anvil.log)"
  anvil --port 8545 >"$LOGS/anvil.log" 2>&1 &
  PIDS+=($!)
  wait_port 8545 30 || fail "anvil did not start. See .local/anvil.log"
  if [ "${RIALFI_KEEP_DATA:-0}" != "1" ]; then
    say "Database: clearing dev data, because the new chain starts empty (set RIALFI_KEEP_DATA=1 to keep it)"
    (cd apps/api && node -e "
      const { Client } = require('pg');
      const c = new Client({ connectionString: process.env.DATABASE_URL });
      c.connect()
        .then(() => c.query(\"SELECT string_agg(format('%I', tablename), ', ') AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'\"))
        .then((r) => r.rows[0].t && c.query('TRUNCATE ' + r.rows[0].t + ' RESTART IDENTITY CASCADE'))
        .then(() => c.end(), (e) => { console.error(e.message); process.exit(1); });
    ")
  fi
fi

say "Chain: deploy contracts"
pnpm --silent --filter @rialfi/api chain:local >"$LOGS/deploy.log" 2>&1 || { tail -20 "$LOGS/deploy.log"; fail "Deploy failed. Full log in .local/deploy.log"; }

say "Database: seed campaigns and gates"
pnpm --silent db:seed

say "API on :8787 (log in .local/api.log)"
DEMO_MODE=1 ALLOW_HEURISTIC_PANEL=1 pnpm --silent --filter @rialfi/api start >"$LOGS/api.log" 2>&1 &
PIDS+=($!)
wait_port 8787 60 || { tail -20 "$LOGS/api.log"; fail "API did not start. Full log in .local/api.log"; }

say "Web on :3000 (log in .local/web.log)"
pnpm --silent --filter @rialfi/web dev >"$LOGS/web.log" 2>&1 &
PIDS+=($!)
wait_port 3000 120 || { tail -20 "$LOGS/web.log"; fail "Web app did not start. Full log in .local/web.log"; }

say "Ready: open http://localhost:3000"
echo "Connect a browser wallet on the local chain (127.0.0.1:8545, chain 31337) with an anvil test key, then Get test \$RLO on Rewards."
echo "Ctrl-C stops everything."
wait
