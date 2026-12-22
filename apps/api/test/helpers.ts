import { privateKeyToAccount, generatePrivateKey, type PrivateKeyAccount } from "viem/accounts";
import type { ModelOutput, WalletSignals } from "@rialfi/core";
import { createApp, createContext } from "../src/app";
import { loadConfig, type Config } from "../src/config";
import { createDb } from "../src/db";
import type { Ctx } from "../src/context";
import type { EvaluationRequest, EvaluationResult, Evaluator } from "../src/evaluators/index";
import { seed } from "../src/scripts/seed";

export const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/rialfi_test";

export function testConfig(): Config {
  return {
    ...loadConfig({}),
    databaseUrl: TEST_DB,
    demoMode: true,
    allowSimulatedRlo: true,
    allowHeuristicPanel: true,
    faucetEnabled: false,
    rpcUrl: null,
    scorerKey: null,
    deployment: null,
    adminToken: "test-admin",
    // The journeys span weeks of fake time on one sign-in; the security tests set their own.
    sessionTtlHours: 24 * 30,
    // Tests never touch mainnet: the harness gives the wallet reader a stub.
    walletRep: { ethRpcUrl: "http://127.0.0.1:1", baseRpcUrl: "http://127.0.0.1:1", enabled: false },
    x: { clientId: "test-client", clientSecret: null, redirectUri: null, authorizeUrl: "https://x.test/i/oauth2/authorize", apiBase: "https://api.x.test" },
  };
}

/** The X account id the stub gives a username (stable, numeric like X's). */
export const xIdFor = (handle: string) => String(1_000_000_000 + ([...handle.toLowerCase()].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 900_000_000, 7)));

/**
 * Stands in for X's token and users/me endpoints. The authorization code is the username to sign in as;
 * a code starting with "deny" makes the token call fail. Records every call for assertions.
 */
export function xStub() {
  const calls: Array<{ url: string; body: string; auth: string | null }> = [];
  const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
  const http = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string" ? init.body : "";
    calls.push({ url, body, auth: headers.get("authorization") });
    if (url.endsWith("/2/oauth2/token")) {
      const f = new URLSearchParams(body);
      const code = f.get("code") ?? "";
      if (code.startsWith("deny") || !f.get("code_verifier")) return json(400, { error: "invalid_request", error_description: "Value passed for the authorization code was invalid." });
      return json(200, { token_type: "bearer", access_token: `tok:${code}`, scope: "users.read tweet.read", expires_in: 7200 });
    }
    if (url.includes("/2/users/me")) {
      const handle = (headers.get("authorization") ?? "").replace("Bearer tok:", "");
      return json(200, { data: { id: xIdFor(handle), username: handle, name: `${handle[0]!.toUpperCase()}${handle.slice(1)}`, profile_image_url: `https://pbs.twimg.com/profile_images/1/${handle}_normal.jpg`, description: `Writing about Rialo as ${handle}.`, profile_banner_url: `https://pbs.twimg.com/profile_banners/${xIdFor(handle)}/1700000000` } });
    }
    if (url.endsWith("/2/oauth2/revoke")) return json(200, { revoked: true });
    return json(404, {});
  }) as typeof fetch;
  return { http, calls };
}

/**
 * Stands in for the mainnet wallet reader. Unknown wallets read as unused (score 0, no boost);
 * `set` gives one wallet readings, `fail` makes reads throw. Counts reads per wallet.
 */
export function walletStub() {
  const data = new Map<string, WalletSignals>();
  const reads = new Map<string, number>();
  let failing = false;
  return {
    set: (address: string, s: Partial<WalletSignals>) => data.set(address.toLowerCase(), { ethTxCount: 0, baseTxCount: 0, ethBalance: 0, ensName: null, ...s }),
    fail: (on: boolean) => {
      failing = on;
    },
    reads: (address: string) => reads.get(address.toLowerCase()) ?? 0,
    read: async (address: string): Promise<WalletSignals> => {
      const a = address.toLowerCase();
      reads.set(a, (reads.get(a) ?? 0) + 1);
      if (failing) throw new Error("node unreachable");
      return data.get(a) ?? { ethTxCount: 0, baseTxCount: 0, ethBalance: 0, ensName: null };
    },
  };
}

export class Clock {
  constructor(public t: Date) {}
  now = () => this.t;
  set(iso: string) {
    this.t = new Date(iso);
  }
  advanceHours(h: number) {
    this.t = new Date(this.t.getTime() + h * 3_600_000);
  }
}

export async function setupHarness(start = "2026-12-02T10:00:00Z") {
  const cfg = testConfig();
  const clock = new Clock(new Date(start));
  const db = createDb(cfg.databaseUrl);
  await seed(db, cfg, clock.now);
  const { rows } = await db.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('schema_migrations')`);
  await db.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  await seed(db, cfg, clock.now);
  const x = xStub();
  const wallets = walletStub();
  cfg.walletRep = { ...cfg.walletRep, enabled: true };
  const ctx: Ctx = createContext(cfg, { db, now: clock.now, adapters: undefined, http: x.http, walletReader: wallets.read });
  const app = createApp(ctx);
  return { cfg, clock, db, ctx, app, x, wallets };
}

export type App = ReturnType<typeof createApp>;

export async function call<T = any>(app: App, method: string, path: string, opts: { body?: unknown; token?: string; admin?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", ...opts.headers };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.admin) headers["x-admin-token"] = opts.admin;
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const json = (await res.json()) as T;
  return { status: res.status, json, headers: res.headers };
}

export interface User {
  account: PrivateKeyAccount;
  token: string;
  handle: string;
}

export async function login(app: App, handle: string): Promise<User> {
  const account = privateKeyToAccount(generatePrivateKey());
  const n = await call(app, "POST", "/v1/auth/nonce", { body: { address: account.address } });
  const signature = await account.signMessage({ message: n.json.message });
  const v = await call(app, "POST", "/v1/auth/verify", { body: { address: account.address, nonce: n.json.nonce, signature }, headers: { "x-session-transport": "bearer" } });
  if (v.status !== 200) throw new Error(`login failed: ${JSON.stringify(v.json)}`);
  return { account, token: v.json.accessToken, handle };
}

/** Runs Sign in with X end to end against the stub: start → /go (cookie) → callback. Returns where X sent the browser back. */
export async function signInWithX(app: App, u: User, opts: { as?: string; code?: string; error?: string; cookie?: string | null } = {}) {
  const start = await call(app, "POST", "/v1/identities/x/start", { token: u.token, body: { returnTo: "/profile" } });
  if (start.status !== 200) return { start, location: null as string | null, authorize: null as URL | null };
  const go = await app.request(new URL(start.json.authorizeUrl).pathname + new URL(start.json.authorizeUrl).search);
  const authorize = new URL(go.headers.get("location")!);
  const cookie = opts.cookie === undefined ? /rialfi_x_state=[^;]+/.exec(go.headers.get("set-cookie") ?? "")?.[0] ?? "" : opts.cookie ?? "";
  const q = new URLSearchParams({ state: authorize.searchParams.get("state")! });
  if (opts.error) q.set("error", opts.error);
  else q.set("code", opts.code ?? opts.as ?? u.handle);
  const cb = await app.request(`/v1/identities/x/callback?${q}`, { headers: cookie ? { cookie } : {} });
  return { start, location: cb.headers.get("location"), authorize };
}

export async function linkX(app: App, u: User) {
  const r = await signInWithX(app, u);
  if (!r.location?.includes("x=connected")) throw new Error(`link failed: ${r.location ?? JSON.stringify(r.start.json)}`);
  return r;
}

/** Deterministic panel member for escalation tests. */
export class StubEvaluator implements Evaluator {
  constructor(
    readonly provider: string,
    readonly modelId: string,
    private readonly q: number,
    private readonly gates: [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2] = [2, 2, 2, 2],
  ) {}
  async evaluate(_req: EvaluationRequest): Promise<EvaluationResult> {
    const output: ModelOutput = {
      gates: { g_alignment: this.gates[0], g_accuracy: this.gates[1], g_compliance: this.gates[2], g_originality: this.gates[3] },
      quality: { ep_score: this.q, tq_score: this.q, me_score: this.q },
      qr_score: 0.2,
      slop_flags: [],
      reasoning: { alignment: "ok", accuracy: "ok", compliance: "ok", originality: "ok", quality_summary: `stub q=${this.q}` },
    };
    return { output, raw: JSON.stringify(output), latencyMs: 1 };
  }
}
