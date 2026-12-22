# Wallet security in RialFi

RialFi never holds a creator's private key or recovery phrase. Keys stay in the creator's own wallet
(MetaMask, Rabby, Coinbase Wallet, or a phone wallet over WalletConnect). RialFi's job is to make sure
that what it asks the wallet to sign can never be turned against the creator, and that a RialFi session
cannot be stolen or reused.

## What protects a connected wallet

| Threat | Protection | Where |
| --- | --- | --- |
| A phishing copy of RialFi asks for a RialFi sign-in signature | Sign-In with Ethereum (EIP-4361): the message names the site's domain, URI, chain, a single-use nonce and a 10-minute expiry. Wallets compare the domain with the page asking and warn on a mismatch. The API refuses to start a sign-in for a page that is not RialFi, and refuses to finish one on a different site than it started on. | `apps/api/src/services/auth.ts` |
| A replayed or forged sign-in | Nonces are single use, tied to one address and expire after 10 minutes. At most 10 sign-in requests per wallet per 10 minutes. | `auth.ts` |
| An injected script copies the session | The session is an HttpOnly, SameSite=Strict, Secure cookie. Page scripts cannot read it, and the browser keeps no token in localStorage. | `auth.ts`, `apps/web/src/lib/api.ts` |
| Another site makes the browser act as the creator (CSRF) | Any request that changes something and carries the cookie must come from a RialFi origin. | `sessionFromRequest` in `auth.ts` |
| A stolen session keeps working | Sessions are server-side rows. They end after 12 hours, on disconnect, or from "Sign-in sessions" on the profile ("Sign out everywhere" ends them all at once). | `auth_sessions`, `components/sessions.tsx` |
| A tampered API response or script points a wallet prompt at another contract | Contract addresses are pinned into the web build. Every transaction is checked before the wallet opens: it must target a pinned RialFi contract and call a function in that contract's own ABI. $RLO allows only two moves: the fee transfer to the treasury (at most 120 $RLO) and the appeal bond approval to the dispute module (at most 10 $RLO). There is never an unlimited approval, a permit, or ETH sent. | `apps/web/src/lib/tx-guard.ts` |
| The wallet switched to another account | Every signature must come from the signed-in address. Otherwise the request stops and asks the creator to switch back. | `apps/web/src/lib/wallet.tsx` |
| Clickjacking: RialFi framed inside another site | `frame-ancestors 'none'` and `X-Frame-Options: DENY`. | `apps/web/next.config.ts` |
| Data sent to a host an injected script picks | A Content Security Policy limits scripts to RialFi's own origin and network calls to RialFi, its RPC and WalletConnect. HSTS, nosniff, a strict referrer policy, and a Permissions-Policy that turns off the camera, microphone and payment APIs. | `next.config.ts`, the API's `secureHeaders` |
| A key kept in browser storage | There is none: the demo wallet was removed. RialFi signs in only with the creator's own wallet, or with X for an account whose wallet already linked it. | `lib/wallet.tsx` |
| Continue with X | Signs in only the creator whose wallet already holds that X account (OAuth 2.0 with PKCE, state bound to a cookie in the browser that started it). The session can read and act on the account, but every payment is still signed by that wallet. | `services/x-oauth.ts` |

## Trusted execution environments (TEE)

A TEE protects keys that a server must hold, by running the signing code in hardware-isolated memory
that even the server's own operator cannot read. RialFi has one such key: the scorer key that publishes
the 6-hour score snapshot and pays out on-chain $RLO. Creators' wallets are not on RialFi's servers, so a
TEE does not change how a connected wallet is protected; the protections above do that.

Moving the scorer key into a TEE needs hardware that Vercel functions do not offer: for example AWS Nitro
Enclaves, Google Cloud Confidential Space, or a hosted TEE signer such as Turnkey. That is a separate
hosting choice. Until it is made, the scorer key stays an encrypted Vercel environment variable, and its
power is limited on chain: its snapshots are open to appeal for 48 hours, and it cannot take $RLO out
of a creator's wallet. A contract can only move $RLO that the creator approved, and the transaction guard
caps every approval at what RialFi charges.
