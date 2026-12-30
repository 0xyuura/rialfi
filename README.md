# RialFi

Social InfoFi & Reputation dApp for the Rialo (`@RialoHQ`) ecosystem: a 3-model AI panel scores posts and gives a
human-readable "Kenapa skormu segini?" explanation. Points, mindshare and tier are all-time. Every 6-hour leaderboard sync that changes the standings
publishes them as a Merkle root on `ScoreRoot`; after a 48-hour challenge window it is final and feeds the SBT
Reputation Passport and partner `AccessGate` claims. `$RLO` is used only as a refundable anti-spam deposit, a
Daily Check-In booster and a dispute bond. There is no pay-per-post (X policy, Jan 2026).

Source-of-truth specs live in [`docs/`](docs/) (`rialfi-spec.md`, `BLUEPRINT-UI-UX-AND-RLO.md`, `RESEARCH.md`, `mechanics.json`).

## Layout

| Path | What |
|---|---|
| `packages/core` | Pure TS: scoring formulas, panel median/escalation, all-time standings snapshots, Merkle tree (OZ-compatible), check-in/quota/$RLO math, social adapters (`XManualAdapter`, Bluesky, Farcaster, Threads stub), sandboxed rubric prompt, contract ABIs |
| `contracts` | Foundry, solc 0.8.28, OZ v5: `RloToken`, `IdentityRegistry`, `ScoreRoot`, `ReputationPassport` (ERC-5192), `CampaignVault`, `AccessGate`, `DisputeModule`, `DailyCheckIn`, `SubmissionFeeEscrow` |
| `db/migrations` | PostgreSQL 16 + pgvector schema (001–006; 005 moves campaign difficulty to English values, 006 stores generated deployment secrets) |
| `apps/api` | Hono API + AI scoring worker + 6-hour standings snapshots (publish/finalize) + disputes |
| `apps/web` | Next.js 16 App Router + Tailwind 4, 5 screens: `/`, `/campaigns`, `/campaigns/[slug]`, `/submit`, `/passport`. All copy is English. Light, dark and match-system themes (switch in the header, remembered in `localStorage`). Design rules in [`apps/web/DESIGN.md`](apps/web/DESIGN.md) |

## Run it on your machine (one command)

Needs Node 22+, pnpm 10 and Foundry (`forge`, `anvil`). For the database, either a PostgreSQL 16 with `pgvector` already on port 5432, or Docker: the script then starts `pgvector/pgvector:pg16` from `docker-compose.yml`.

```bash
pnpm local
```

It installs packages if needed, migrates, starts anvil, deploys every contract, seeds 3 campaigns and 3 gates, then runs the API (offline judges, demo snapshots) and the web app. Open http://localhost:3000 when it prints `Ready`. Logs go to `.local/`, and Ctrl-C stops everything it started. Each run starts a fresh chain, so the script clears the dev data first; set `RIALFI_KEEP_DATA=1` to keep it.

## Deploy to Vercel (hosted demo)

One Vercel project serves both the web app and the API: `apps/web/src/app/api/[[...path]]/route.ts` mounts the API at `/api`,
and a worker pass runs after each response (there are no background processes on Vercel). A hosted deploy has no local chain,
so it runs as a demo: post snapshots typed in by hand, the offline judges, and `$RLO` simulated in a ledger. The practice banner identifies local scoring.

1. On vercel.com: **Add New → Project**, import this GitHub repository, and set **Root Directory** to `apps/web`.
   The build command comes from `apps/web/vercel.json`: it migrates and seeds the database, then builds Next.js.
2. In the project: **Storage → Create Database → Neon** (Postgres with pgvector), connected to all environments.
   It sets `DATABASE_URL`. The first build fails until this database exists; redeploy once it is connected.
3. Optional environment variables:
   - `JWT_SECRET`, `ADMIN_TOKEN`: if unset, random values are generated on first start and kept in the `app_secrets` table.
   - `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`, `OPENAI_API_KEY`: use the real 3-model panel instead of the offline judges.
   - `DEMO_MODE=0`: fetch posts from the platforms instead of typed snapshots.
   - `RPC_URL`, `SCORER_PRIVATE_KEY` and `DEPLOYMENT_JSON` (the content of `contracts/deployments/<chainId>.json`): real `$RLO` on a public chain.
     The live site runs on Base Sepolia (`contracts/deployments/84532.json`). The scorer key sends the welcome grant and
     check-in rewards from its $RLO and pays their gas, so keep it funded with Base Sepolia ETH; creators pay the gas
     of their own fee transfers.

## Quick start, step by step (local, fully on-chain on anvil)

Prereqs: Node 22+, pnpm 10, PostgreSQL 16 with `pgvector`, Foundry (`forge`, `anvil`).

```bash
pnpm install
```

```bash
createdb rialfi && psql -d rialfi -c "CREATE EXTENSION IF NOT EXISTS vector"
```

```bash
pnpm db:migrate && pnpm db:seed
```

Start a local chain (its own terminal), then deploy. `chain:local` deploys every contract, seeds 3 gates and writes `apps/api/.env.local`:

```bash
anvil --port 8545
```

```bash
pnpm --filter @rialfi/api chain:local
```

Run the API with the offline dev panel and demo snapshots, then the web app:

```bash
DEMO_MODE=1 ALLOW_HEURISTIC_PANEL=1 pnpm dev:api
```

```bash
pnpm dev:web
```

Open http://localhost:3000 and click **Connect wallet** with a browser wallet (MetaMask, Rabby) on the local
chain (`http://127.0.0.1:8545`, chain id 31337) holding one of anvil's printed test keys, then **Get test $RLO**
on Rewards. Once that wallet has linked X, **Continue with X** in the same dialog signs you in without it. Without anvil, set `ALLOW_SIMULATED_RLO=1` and every `$RLO` flow is simulated in the ledger.

Standings snapshots run on their own: the worker (and, on Vercel, a pass after each request) takes the 6-hour
leaderboard sync, publishes a snapshot when the standings changed, and finalizes snapshots whose 48-hour challenge
window passed with no open appeal. To run that pass by hand:

```bash
curl -X POST -H "x-admin-token: $ADMIN_TOKEN" http://localhost:8787/v1/admin/snapshots/run
```

## Environment (`apps/api`)

| Var | Default / meaning |
|---|---|
| `DATABASE_URL` | `postgres://postgres@localhost:5432/rialfi` |
| `PORT`, `CORS_ORIGIN` | `8787`, `http://localhost:3000` |
| `JWT_SECRET`, `ADMIN_TOKEN` | session signing; `x-admin-token` for campaign create / snapshot and leaderboard admin routes |
| `RPC_URL`, `SCORER_PRIVATE_KEY` and `DEPLOYMENT_JSON` (or `CHAIN_ID` / `DEPLOYMENT_FILE`) | on-chain mode: $RLO is the ERC-20 token. Grants and check-in rewards are sent from the scorer key; post fees are wallet transfers to the deployment's `Treasury` (the scorer when absent). Without them $RLO is an in-app balance |
| `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`, `OPENAI_API_KEY` (or `OPEN_WEIGHTS_API_KEY` + `OPEN_WEIGHTS_BASE_URL`) | real 3-model panel |
| `PANEL_MODEL_*`, `ESCALATION_MODEL_*` | override panel and escalation model IDs |
| `FARCASTER_HUB_URL`, `DEFAULT_KB` | adapter hub, default knowledge base |
| `WORKER_INTERVAL_MS`, `DISABLE_WORKER=1` | worker loop |
| `WALLETCONNECT_PROJECT_ID` | Reown project id; shows the WalletConnect (QR) option. Public value, add the site domain to its allowlist on Reown |
| `X_CLIENT_ID`, `X_CLIENT_SECRET` | Sign in with X (OAuth 2.0 + PKCE). Client ID of the X app is public; the secret is only for a "Web App" type client, set it in the host's env, never in git. Callback: `<site>/api/v1/identities/x/callback`. Without `X_CLIENT_ID` the button reads "not set up" |
| `X_REDIRECT_URI`, `APP_ORIGIN`, `API_PATH_PREFIX` | override the callback URL, the site users return to, and the API mount path (`/api` on Vercel) |
| **Dev-only flags** | `DEMO_MODE` (paste post text instead of fetching), `ALLOW_HEURISTIC_PANEL` (offline deterministic judges), `ALLOW_SIMULATED_RLO`, `DEV_FAUCET` |

For local browser tests, `pnpm camofox` starts [camofox-browser](https://github.com/jo-inc/camofox-browser)
on `127.0.0.1:9377` using `.mcp.json`. Keep the port local. Do not deploy this service to Vercel, automate X, scrape timelines, or collect engagement through the browser.

The web app reads `NEXT_PUBLIC_API_URL` (default `http://localhost:8787`). The practice banner appears when scoring uses local rules.

## Tests

```bash
pnpm --filter @rialfi/core test
```

```bash
pnpm test:contracts
```

API tests need the `rialfi_test` database (migrated). `chain.test.ts` spawns its own anvil on port 8546 and is skipped if Foundry is missing:

```bash
pnpm --filter @rialfi/api test
```

Current status: core 55/55, contracts 41/41, API 29/29 (21 end-to-end + 8 against a real anvil deployment). A
Playwright beginner journey also passed through the real UI: landing → Dompet Demo → faucet → link X →
free check-in → voucher submit → Boosted upgrade (permit) → $RLO deposit submit with refund → Passport.

## Acceptance criteria

| AC | Where verified |
|---|---|
| AC-01 one-time proof-of-control, identity can't be claimed twice | `e2e.test.ts` (ALREADY_CLAIMED), `chain.test.ts` (IdentityRegistry) |
| AC-02 daily/weekly quota → `rate_limited`, no deposit, no LLM | `e2e.test.ts` |
| AC-03 cosine ≥ 0.88 duplicate rejected before LLM and before $RLO | `e2e.test.ts` (0 evaluations, voucher untouched) |
| AC-04 3-model median, escalation to 5 when spread > 1.5 | `e2e.test.ts` (stub evaluators), `core/test/panel.test.ts` |
| AC-05 4 gates × quality × log engagement formula | `core/test/scoring.test.ts` |
| AC-06 snapshot Merkle root on-chain equals API root, proofs verify, Passport mint | `chain.test.ts`, `contracts/test` |
| AC-07 AccessGate claim by tier/rep/mindshare | `e2e.test.ts`, `chain.test.ts` |
| AC-08 48h dispute: bond, 5-model re-run, finalize blocked while open | `e2e.test.ts`, `chain.test.ts` |
| $RLO 80% refund / 50% burn + 50% pool, Boosted discount, free voucher | `chain.test.ts`, `RloFlows.t.sol`, `e2e.test.ts` |

## Deviations and open points

- Contracts are EVM reference Solidity; Rialo itself is SVM/RISC-V, so porting is future work. The TEE attestation is stubbed with the scorer key's signature.
- The dispute bond is paid in `$RLO` (approve + `openDispute`), not in a native token.
- The Anthropic evaluator omits `temperature` and uses structured JSON output with a fallback for model refusals.
- Gemini/OpenAI model ids are defaults and not verified against live APIs. The heuristic panel is for offline dev only.
- The slash ledger row records amount 0 because the funds go on-chain (burn + pool), not back to the user.
- On-chain appeals need a published snapshot that includes the post (the next 6-hour sync). Off chain an appeal opens right after scoring.
- `DailyCheckIn` allows a same-day Free → Boosted upgrade, which keeps the streak the attestor already synced.
