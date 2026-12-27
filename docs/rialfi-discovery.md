# RialFi contributions and discovery

## Account choices

Open `/signup` or the join dialog. X OAuth uses the existing callback, state cookie and PKCE flow. Unlinked X users get a revocable community session in an HttpOnly cookie. This session supports proof submission and history. It has no address, spending authority, welcome grant or on-chain privileges. A verified X member can link an EVM wallet from Profile. The SIWE statement includes the X handle and immutable X ID. Verification links the account, retires community sessions, and applies the existing grant checks in the same transaction. An already linked wallet cannot silently replace a different X identity.

Wallet-first signup supports EIP-6963 announcements, injected EIP-1193 providers, legacy multi-provider arrays and WalletConnect with a configured project ID. The existing X verification step is needed for public contributions and rankings. Register each site's callback at `/api/v1/identities/x/callback` with the X app.

## Scoring

The direct provider panel remains first choice when fully configured. Otherwise set a server-only `AI_GATEWAY_API_KEY` or enable Vercel OIDC for the function. Set `RIALFI_GATEWAY=off` to disable automatic OIDC routing. Gateway inference may incur usage charges. Check project budget and provider permissions before enabling submissions.

The optional `RIALFI_GATEWAY_MODELS` setting accepts five distinct comma-separated provider/model identifiers. Use three different providers in the first three positions. The final two evaluate disputed or ambiguous work. The response is schema-constrained and checked by the existing core parser. The worker stores per-judge results with their prompt versions and response hashes.

Without a configured panel or credential, the API rejects preflight and new evaluations. A model failure pauses new preflights on that worker instance for a minute. The worker retains its existing retries. Checking credentials does not guarantee available provider credits or a successful reply. A transfer signed before an upstream error is not automatically reversed. Test a real evaluation and a forced review on an isolated deployment before accepting paid submissions. Offline heuristics require DEMO_MODE=1 and ALLOW_HEURISTIC_PANEL=1 with simulated balances.

## Discovery

Apply `db/migrations/100_rialfi_contributions.sql` via the existing migration runner. No historical score is automatically labelled live. Explore and Mindshare require a live source, live scoring, a passing uncontested post and an active verified X identity. Existing leaderboard and snapshot history are unchanged.

- `/mindshare` uses the core share formula over the selected live posts and qualifying smart engagement received on them within the window. Rolling ranges compare with the preceding window. All time has no delta.
- `/explore` lists reviewed contributions and live scored posts, with search, ordering, source filters and pagination. Review-only work receives no automatic points.
- `/contribute` accepts a public HTTPS URL and authorship explanation. A contributor can submit five items in a rolling day. Submissions start private and pending.

## Review API

Use the existing admin credential from a trusted server. Never include it in the web app. On Vercel prefix each path below with `/api`. Send the credential in the `x-admin-token` header.

1. GET `/v1/admin/contributions` returns up to 100 pending entries, oldest first.
2. Verify authorship and relevance to Rialo. Check that the evidence is public, safe to publish and free of private data. Submitted links are untrusted. The service never fetches them automatically.
3. POST `/v1/admin/contributions/{id}` with JSON `{"status":"approved","note":"Authorship and linked change verified."}` or use `rejected` with a reason. Only pending work can transition. Review notes appear to the submitter. Approved evidence appears in Explore.

## Verification

Run `pnpm typecheck`, `pnpm --filter @rialfi/api exec vitest run test/discovery.test.ts` and `pnpm --filter @rialfi/web build`. The focused test suite stubs provider calls. Configure a separate database and testnet credentials before enabling a Vercel preview of this branch. Its automatic deployment is disabled because the linked preview configuration shares production database settings and the hosted build also runs migrations and seeding.

## Free draft scoring

On the campaign brief, Check your draft runs a local heuristic with the campaign rules and the offline evaluator's neutral bias. A failed gate, rule, repeated passage or near-copy of the campaign example scores zero. Passing estimates normalize the existing depth and technical weights to 100. This is a writing aid. It cannot verify claims, detect all plagiarism, inspect media, or infer engagement. The example check only covers the campaign example when one is provided. Drafts do not enter the submission pipeline, settle tokens or affect standings. No AI credentials or demo mode are needed.

For the ten seeded campaigns, the draft check asks for at least two distinct topic signals. Technical detail averages the neutral technical estimate with coverage of four topic concepts. Matching includes common English and Indonesian terms. This is keyword matching, so paraphrases can be missed and wrong claims can still pass.
