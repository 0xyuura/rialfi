import { privateKeyToAccount, generatePrivateKey, type PrivateKeyAccount } from "viem/accounts";
import type { ModelOutput } from "@rialfi/core";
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
    epochGenesis: new Date("2026-12-01T00:00:00Z"),
    rpcUrl: null,
    scorerKey: null,
    deployment: null,
    adminToken: "test-admin",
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
  const ctx: Ctx = createContext(cfg, { db, now: clock.now, adapters: undefined });
  const app = createApp(ctx);
  return { cfg, clock, db, ctx, app };
}

export type App = ReturnType<typeof createApp>;

export async function call<T = any>(app: App, method: string, path: string, opts: { body?: unknown; token?: string; admin?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.admin) headers["x-admin-token"] = opts.admin;
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const json = (await res.json()) as T;
  return { status: res.status, json };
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
  const v = await call(app, "POST", "/v1/auth/verify", { body: { address: account.address, nonce: n.json.nonce, signature } });
  if (v.status !== 200) throw new Error(`login failed: ${JSON.stringify(v.json)}`);
  return { account, token: v.json.accessToken, handle };
}

export async function linkX(app: App, u: User) {
  await call(app, "POST", "/v1/identities/challenge", { token: u.token, body: { platform: "x_manual" } });
  const r = await call(app, "POST", "/v1/identities/verify", { token: u.token, body: { platform: "x_manual", handle: u.handle, demo: true } });
  if (r.status !== 200) throw new Error(`link failed: ${JSON.stringify(r.json)}`);
  return r.json;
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
