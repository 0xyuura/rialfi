/**
 * Wallet reputation boost: the linked wallet's on-chain score (Ethereum + Base) multiplies the points of new posts,
 * 1.00x to 3.00x. One read per wallet per UTC day, refreshed after 00:00 UTC; each post keeps the boost it got.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { walletBoost, walletScore } from "@rialfi/core";
import { runWorkerOnce } from "../src/services/worker";
import { refreshStaleWalletReputations } from "../src/services/wallet-rep";
import { call, linkX, login, setupHarness, type User } from "./helpers";

let h: Awaited<ReturnType<typeof setupHarness>>;
let rich: User, fresh: User;

const POST_A = `Reactive Transactions di @RialoHQ menghapus kebutuhan keeper bot: kontrak menjadwalkan sendiri eksekusi saat kondisi terpenuhi.
Saya membuat demo likuidasi otomatis ketika harga turun di bawah ambang, lengkap dengan diagram arsitektur dan kode.
Bagian tersulit adalah menulis predikatnya dengan benar agar tidak terpicu dua kali.`;
const POST_B = `Stake for service di @RialoHQ: validator dibayar untuk menjalankan job off-chain yang dijadwalkan kontrak sendiri.
Saya bandingkan biayanya dengan bot keeper biasa dan menggambar alur pembayarannya, dari deposit stake sampai slashing kalau job gagal.
Hasilnya cukup jelas untuk tim kecil.`;
const demo = (text: string) => ({ text, likes: 40, reposts: 6, replies: 5, impressions: 2500, mediaDescriptions: ["diagram arsitektur buatan sendiri"] });

const RICH = { ethTxCount: 40, baseTxCount: 120, ethBalance: 0.3, ensName: "rich.eth" };

beforeAll(async () => {
  h = await setupHarness("2026-12-02T10:00:00Z");
  rich = await login(h.app, "richie");
  fresh = await login(h.app, "freshie");
  for (const u of [rich, fresh]) await linkX(h.app, u);
  h.wallets.set(rich.account.address, RICH);
});
afterAll(async () => {
  await h?.db.end();
});

describe("wallet reputation boost", () => {
  it("the profile shows the score, each reading and the boost, read once per UTC day", async () => {
    const expected = walletScore(RICH);
    const p = await call(h.app, "GET", `/v1/profiles/${rich.account.address}`);
    expect(p.status).toBe(200);
    const w = p.json.walletReputation;
    expect(w.available).toBe(true);
    expect(w.score).toBe(expected.score);
    expect(w.boost).toBe(walletBoost(expected.score));
    expect(w.boost).toBeGreaterThan(1);
    expect(w.maxBoost).toBe(3);
    expect(w.day).toBe("2026-12-02");
    expect(w.nextRefreshAt).toBe("2026-12-03T00:00:00.000Z");
    expect(w.parts.find((x: { key: string }) => x.key === "ens").reading).toBe("rich.eth");
    expect(w.parts.find((x: { key: string }) => x.key === "baseTx").reading).toBe("120 sent");
    await call(h.app, "GET", `/v1/profiles/${rich.account.address}`);
    await call(h.app, "GET", "/v1/creators/me/wallet-reputation", { token: rich.token });
    expect(h.wallets.reads(rich.account.address)).toBe(1);
  });

  it("an unused wallet scores 0 and posts keep 1.00x", async () => {
    const w = (await call(h.app, "GET", "/v1/creators/me/wallet-reputation", { token: fresh.token })).json;
    expect(w.score).toBe(0);
    expect(w.boost).toBe(1);
    expect(w.next).toEqual({ min: 150, boost: 1.25 });
  });

  it("a scored post is multiplied by the boost and keeps base points and boost on the row", async () => {
    const a = await call(h.app, "POST", "/v1/submissions", { token: rich.token, body: { url: "https://x.com/richie/status/190000000009001", demoContent: demo(POST_A) } });
    const b = await call(h.app, "POST", "/v1/submissions", { token: fresh.token, body: { url: "https://x.com/freshie/status/190000000009002", demoContent: demo(POST_B) } });
    expect(a.status).toBe(202);
    expect(b.status).toBe(202);
    await runWorkerOnce(h.ctx);
    const sa = (await call(h.app, "GET", `/v1/submissions/${a.json.submissionId}`)).json;
    const sb = (await call(h.app, "GET", `/v1/submissions/${b.json.submissionId}`)).json;
    expect(sa.status).toBe("scored");
    const boost = walletBoost(walletScore(RICH).score);
    expect(sa.walletBoost).toBe(boost);
    expect(sa.finalPoints).toBeCloseTo(sa.basePoints * boost, 2);
    expect(sa.explainer.points.walletBoost).toBe(boost);
    expect(sa.explainer.summary).toMatch(/on-chain reputation then multiplied it by/);
    expect(sb.walletBoost).toBe(1);
    expect(sb.finalPoints).toBeCloseTo(sb.basePoints, 4);

    const p = (await call(h.app, "GET", `/v1/profiles/${rich.account.address}`)).json;
    expect(p.walletReputation.extraPoints).toBeCloseTo(sa.finalPoints - sa.basePoints, 1);
    expect(p.ranking.totalPoints).toBeCloseTo(sa.finalPoints, 1);
  });

  it("refreshes after 00:00 UTC; a failed read keeps yesterday's score, and old posts keep their boost", async () => {
    const before = (await call(h.app, "GET", "/v1/submissions", { token: rich.token })).json;
    h.clock.set("2026-12-03T00:05:00Z");
    h.wallets.fail(true);
    const stale = (await call(h.app, "GET", `/v1/profiles/${rich.account.address}`)).json.walletReputation;
    expect(stale.stale).toBe(true);
    expect(stale.day).toBe("2026-12-02");
    expect(stale.score).toBe(walletScore(RICH).score);

    h.wallets.fail(false);
    h.wallets.set(rich.account.address, { ...RICH, ensName: null, baseTxCount: 0, ethBalance: 0 });
    h.clock.set("2026-12-03T00:07:00Z");
    const n = await refreshStaleWalletReputations(h.ctx, 10);
    expect(n).toBeGreaterThanOrEqual(1);
    const now = (await call(h.app, "GET", `/v1/profiles/${rich.account.address}`)).json.walletReputation;
    expect(now.stale).toBe(false);
    expect(now.day).toBe("2026-12-03");
    expect(now.score).toBeLessThan(stale.score);

    const after = (await call(h.app, "GET", "/v1/submissions", { token: rich.token })).json;
    expect(after).toEqual(before);
  });
});
