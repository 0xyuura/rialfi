/**
 * Campaign rotation: six campaigns open at a time, each closing on its own day within two weeks; a closed one is
 * archived and the next topic from the library opens in its place, so the board never runs dry.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rotateCampaigns, ROTATION } from "../src/services/rotation";
import { seed, SEED_CAMPAIGNS } from "../src/scripts/seed";
import { call, setupHarness } from "./helpers";

let h: Awaited<ReturnType<typeof setupHarness>>;
type Card = { slug: string; topic: string; startsAt: string; endsAt: string; status: string };
const board = async () => (await call<Card[]>(h.app, "GET", "/v1/campaigns")).json;
const DAY = 86_400_000;

beforeAll(async () => {
  h = await setupHarness("2026-12-02T10:00:00Z");
});
afterAll(async () => {
  await h.db.end();
});

describe("campaign rotation", () => {
  it("a deploy (the seed running again) moves no deadline and opens nothing new", async () => {
    const before = await board();
    await seed(h.db, h.cfg, h.clock.now);
    expect(await board()).toEqual(before);
  });

  it("when the first campaign closes, it leaves the board and a waiting topic opens for its own one to two weeks", async () => {
    const before = await board();
    const first = [...before].sort((a, b) => Date.parse(a.endsAt) - Date.parse(b.endsAt))[0]!;
    h.clock.set(new Date(Date.parse(first.endsAt) + 60_000).toISOString());
    const turn = await rotateCampaigns(h.ctx);
    expect(turn.closed).toEqual([first.slug]);
    expect(turn.opened).toHaveLength(1);

    const after = await board();
    expect(after).toHaveLength(ROTATION.open);
    expect(after.map((c) => c.slug)).not.toContain(first.slug);
    const fresh = after.find((c) => c.slug === turn.opened[0])!;
    expect(before.map((c) => c.topic)).not.toContain(fresh.topic);
    const days = (Date.parse(fresh.endsAt) - Date.parse(fresh.startsAt)) / DAY;
    expect(days).toBeGreaterThanOrEqual(ROTATION.minDays);
    expect(days).toBeLessThanOrEqual(ROTATION.maxDays);
    expect(new Set(after.map((c) => c.endsAt.slice(0, 10))).size).toBe(ROTATION.open);

    // The closed campaign is still there by its link, marked archived.
    const old = await call(h.app, "GET", `/v1/campaigns/${first.slug}`);
    expect(old.json.status).toBe("archived");
  });

  it("over two months every topic runs, a topic comes back as a new run with its own link, and the board stays full", async () => {
    const seen = new Set<string>();
    const end = Date.parse("2027-02-02T10:00:00Z");
    while (h.clock.now().getTime() < end) {
      h.clock.advanceHours(12);
      await rotateCampaigns(h.ctx);
      const open = await board();
      expect(open).toHaveLength(ROTATION.open);
      for (const c of open) seen.add(c.slug);
    }
    const topics = new Set([...seen].map((s) => s.replace(/-\d+$/, "")));
    for (const t of SEED_CAMPAIGNS) expect(topics).toContain(t.slug);
    expect([...seen].some((s) => /-2$/.test(s))).toBe(true);
  });
});
