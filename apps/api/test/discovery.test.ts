import { afterEach, describe, it, expect, vi } from "vitest";
import { createPanel, requirePanel } from "../src/evaluators";
import { loadConfig } from "../src/config";
import { parseProof } from "../src/services/community";
import { share } from "../src/services/discovery";
import { runPanel } from "../src/services/worker";
import type { Ctx } from "../src/context";

afterEach(() => vi.unstubAllGlobals());
describe("Live scoring", () => {
  it("pauses scoring without credentials even when heuristic fallback was left enabled", async () => {
    const p = createPanel(loadConfig({ ALLOW_HEURISTIC_PANEL: "1" }), {});
    await expect(requirePanel(p)).rejects.toMatchObject({ status: 503 });
    expect(createPanel(loadConfig({ DEMO_MODE: "1", ALLOW_HEURISTIC_PANEL: "1" }), {}).mode).toBe("heuristic");
  });
  it("rejects duplicate gateway judges", () => {
    expect(createPanel(loadConfig({}), { AI_GATEWAY_API_KEY: "fake", RIALFI_GATEWAY_MODELS: "a/a,a/a,a/a,a/a,a/a" }).mode).toBe("unavailable");
  });
  it("evaluates through three distinct providers and persists both additional judges for an appeal", async () => {
    const cfg = loadConfig({}),
      panel = createPanel(cfg, { AI_GATEWAY_API_KEY: "mock" });
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("https://ai-gateway.vercel.sh/v1/chat/completions");
      expect(JSON.parse(String(init.body)).response_format.json_schema.strict).toBe(true);
      const output = {
        gates: { g_alignment: 2, g_accuracy: 2, g_compliance: 2, g_originality: 2 },
        quality: { ep_score: 4, tq_score: 4, me_score: 3 },
        qr_score: 0.5,
        slop_flags: [],
        reasoning: {
          alignment: "The example explains Rialo.",
          accuracy: "Consistent with the docs.",
          compliance: "Meets all requirements.",
          originality: "Original example.",
          quality_summary: "Good technical detail.",
        },
      };
      return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const query = vi.fn(async () => ({ rows: [] }));
    const ctx = { cfg, panel, db: { query } } as unknown as Ctx;
    const sample = { id: "1", platform: "x_manual", posted_at: new Date(), content_text: "An example post about Rialo and REX." };
    expect(new Set(panel.round1.map((x) => x.provider)).size).toBe(3);
    await runPanel(ctx, sample);
    expect(query).toHaveBeenCalledTimes(3);
    await runPanel(ctx, sample, { forceFive: true });
    expect(query).toHaveBeenCalledTimes(8);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });
  it("does not turn a failed response into a passing score", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "unavailable" }, { status: 503 }));
    const p = createPanel(loadConfig({}), { AI_GATEWAY_API_KEY: "mock" });
    await expect(p.round1[0]!.evaluate({ system: "test", payload: "test" })).rejects.toThrow("HTTP 503");
  });
});
describe("Public discovery", () => {
  it("allocates 100% with and without smart engagement", () => {
    const rows = ["a", "b"].map((id) => ({ id, handle: id, points: 10, posts: 1, smart: 0 }));
    expect(share(rows, []).map((r) => r.share)).toEqual([50, 50]);
    expect(share(rows, [{ id: "b", engager: "a", weight: 1 }]).map((r) => r.share)).toEqual([65, 35]);
    expect(share([], [])).toEqual([]);
  });
  const proof = {
    title: "Rialo REX",
    kind: "Code",
    description: "I wrote the tutorial and a demo for verification.",
    evidence: "https://github.com/org/repo/pull/1?utm_source=chat",
  };
  it("normalizes evidence before review", () => expect(parseProof(proof).evidence).toBe("https://github.com/org/repo/pull/1"));
  it.each(["http://github.com/org", "javascript:alert(1)", "https://localhost", "https://user@example.com", "https://example.org/git"])(
    "refuses invalid code evidence %s",
    (evidence) => expect(() => parseProof({ ...proof, evidence })).toThrow(),
  );
  it("rejects client-supplied approval", () => expect(() => parseProof({ ...proof, status: "approved" })).toThrow());
});
