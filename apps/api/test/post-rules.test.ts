/**
 * Post rules at submit: a post that misses something the campaign asks for, or breaks a house rule, is sent back
 * with 422 before any fee or record, and the free preview lists every rule with its result.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, linkX, login, setupHarness, type User } from "./helpers";

let h: Awaited<ReturnType<typeof setupHarness>>;
let ana: User;

const GOOD = `A public chain is a glass office: great for trust, useless for your passport. @RialoHQ REX is the closed room next to it.
Your ID goes in encrypted, the check runs inside, and the chain only sees one answer that anyone can verify without seeing the ID itself.`;
const demo = (text: string, extra: Record<string, unknown> = {}) => ({ text, likes: 10, reposts: 1, replies: 1, impressions: 500, ...extra });
const balance = async () => BigInt((await call(h.app, "GET", "/v1/rlo/ledger", { token: ana.token })).json.summary.balanceAtto);
const url = (n: number) => `https://x.com/ana/status/19000000004${String(n).padStart(4, "0")}`;

beforeAll(async () => {
  h = await setupHarness("2026-12-02T10:00:00Z");
  ana = await login(h.app, "ana");
  await linkX(h.app, ana);
});
afterAll(async () => {
  await h?.db.end();
});

describe("post rules at submit", () => {
  it("the campaign page carries the post needs", async () => {
    const c = await call(h.app, "GET", "/v1/campaigns/web-calls-without-oracles");
    expect(c.json.postNeeds).toMatchObject({ mention: ["@RialoHQ"], link: "rialo.io", media: true, minWords: 35 });
  });

  it("the preview lists every rule; an en dash and a missing link fail", async () => {
    const pf = await call(h.app, "POST", "/v1/submissions/preflight", {
      token: ana.token,
      body: { url: url(1), campaignSlug: "web-calls-without-oracles", demoContent: demo(GOOD.replace("office:", "office \u2013"), { mediaDescriptions: ["flow diagram"] }) },
    });
    expect(pf.status).toBe(200);
    const failed = pf.json.rules.filter((r: { ok: boolean }) => !r.ok).map((r: { key: string }) => r.key);
    expect(failed).toEqual(["link", "dash"]);
    expect(pf.json.checks.find((c: { key: string }) => c.key === "needs").ok).toBe(false);
    expect(pf.json.checks.find((c: { key: string }) => c.key === "house").ok).toBe(false);
  });

  it("a post that breaks a rule is a 422 and costs nothing; the fixed post goes through", async () => {
    const before = await balance();
    const bad = await call(h.app, "POST", "/v1/submissions", { token: ana.token, body: { url: url(2), campaignSlug: "meet-rex", demoContent: demo(`${GOOD} A real game changer!`) } });
    expect(bad.status).toBe(422);
    expect(bad.json.error.code).toBe("CHECK_HOUSE");
    expect(bad.json.error.message).toMatch(/stock phrases/);
    expect(await balance()).toBe(before);

    const short = await call(h.app, "POST", "/v1/submissions", { token: ana.token, body: { url: url(3), campaignSlug: "meet-rex", demoContent: demo("@RialoHQ REX keeps inputs private.") } });
    expect(short.status).toBe(422);
    expect(short.json.error.code).toBe("CHECK_NEEDS");
    expect(await balance()).toBe(before);

    const ok = await call(h.app, "POST", "/v1/submissions", { token: ana.token, body: { url: url(4), campaignSlug: "meet-rex", demoContent: demo(GOOD) } });
    expect(ok.status).toBe(202);
  });
});
