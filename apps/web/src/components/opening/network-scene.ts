import { rankTier, SMART_ENGAGEMENT, type SmartEngagementKind } from "@rialfi/core/client";

/**
 * The landing's opening: people, drawn as head-and-shoulders glyphs, going from one person alone to
 * one connected network inside RialFi. Driven by one number `p` in [0, 3]:
 *   0  you, alone; the people around you are there but not connected
 *   1  replies and quotes from ranked creators reach you, each line as thick as its real weight
 *   2  creators who answer each other close into Circles
 *   3  the Circles join, everyone sits on one board, coloured by the tier their rank gives them,
 *      and the RialFi tile closes around all of it.
 * The crowd is an illustration (seeded, the same on every visit). The rules it shows are real:
 * line weights come from SMART_ENGAGEMENT, tier colours from rankTier over the crowd's ranks.
 */

type Kind = "ring" | "inner" | "bridge";

interface Person {
  x: number;
  y: number;
  /** 0 far, 1 near: drives parallax, size and brightness. */
  depth: number;
  size: number;
  cluster: number;
  /** Progress at which the first line reaches this person. */
  joinAt: number;
  tier: number;
  /** For people in your first ring: when their tier colour shows (their reply is what you read). */
  tierAt: number;
  you: boolean;
}

interface Link {
  a: number;
  b: number;
  t0: number;
  dur: number;
  kind: Kind;
  /** Line width in CSS pixels. */
  width: number;
}

interface Cluster {
  cx: number;
  cy: number;
  r: number;
  members: number[];
  start: number;
}

export interface Replier {
  tier: number;
  kind: SmartEngagementKind;
  weight: number;
}

export interface Anchor {
  x: number;
  y: number;
  alpha: number;
  /** Where the label sits against the point, as fractions of its own size (-1 = fully left or above). */
  ox: number;
  oy: number;
}

const TIER_RGB: Record<number, [number, number, number]> = {
  1: [125, 135, 146], // Stone
  2: [184, 196, 211], // Silver
  3: [239, 181, 83], // Gold
  4: [99, 209, 143], // Emerald
  5: [131, 150, 255], // Sapphire
  6: [180, 157, 255], // Legend
};
const NEUTRAL: [number, number, number] = [222, 216, 200]; // Rialo bone, dimmed
const TEAL: [number, number, number] = [169, 221, 211]; // Rialo seafoam
const LINE: [number, number, number] = [214, 208, 192];
const NODE = 9;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  if (!Number.isFinite(a)) return 0;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rgba = (c: readonly number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
const mix = (a: readonly number[], b: readonly number[], t: number) => [lerp(a[0]!, b[0]!, t), lerp(a[1]!, b[1]!, t), lerp(a[2]!, b[2]!, t)].map(Math.round);

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Your first ring: which of them reply or quote, and the three whose weight is labelled. */
const RING_KINDS: SmartEngagementKind[] = ["quote", "reply", "reply", "quote", "quote", "reply", "reply"];
const LABELLED = [0, 2, 4] as const;

export class NetworkScene {
  p = 0;
  /** 0 to 1, the one-time entrance after load. */
  intro = 0;
  /** Width in pixels of the RialFi label that sits on the tile's top edge; the edge leaves this gap for it. */
  tileGap = 0;
  readonly people: Person[] = [];
  readonly links: Link[] = [];
  readonly clusters: Cluster[] = [];
  readonly repliers: Replier[] = [];
  private half = 0;
  private ctx: CanvasRenderingContext2D;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private px = 0;
  private py = 0;
  private lastKey = "";
  private fit = 1;
  private ax = 0;
  private ay = 0;
  private compact = false;
  /** Narrow screens: the drawing keeps to the band above the copy. `zones` holds that band's lower edge in
   *  pixels for each chapter (the top of its copy); below it the drawing fades out, so text never sits on it. */
  private zones: number[] = [];
  private zoneY = 0;
  private room = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    this.ctx = ctx;
    this.build();
  }

  private build() {
    const rnd = mulberry32(20261217);
    const P = this.people;
    const add = (x: number, y: number, cluster: number, you = false) => {
      P.push({ x, y, depth: you ? 1 : 0.15 + rnd() * 0.85, size: you ? 1.55 : 0.82 + rnd() * 0.3, cluster, joinAt: you ? 0 : Infinity, tier: 0, tierAt: Infinity, you });
      return P.length - 1;
    };
    const far = (x: number, y: number, min: number) => P.every((q) => Math.hypot(q.x - x, q.y - y) >= min);

    // You, and the seven people closest to you.
    const you = add(0, 0, 0, true);
    const ring: number[] = [];
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 7 + (rnd() - 0.5) * 0.35;
      const r = 54 + rnd() * 18;
      ring.push(add(Math.cos(a) * r, Math.sin(a) * r, 0));
    }
    this.clusters.push({ cx: 0, cy: 0, r: 0, members: [you, ...ring], start: 1.02 });

    // Eight other groups around yours, none overlapping.
    const placed: Array<{ x: number; y: number; r: number }> = [{ x: 0, y: 0, r: 96 }];
    for (let k = 0; k < 8; k++) {
      const n = 7 + Math.floor(rnd() * 6);
      const R = 34 + n * 3.4;
      let cx = 0;
      let cy = 0;
      for (let tries = 0; tries < 200; tries++) {
        const a = (k * Math.PI * 2) / 8 + 0.4 + (rnd() - 0.5) * 0.5;
        const d = 215 + rnd() * (110 + tries);
        cx = Math.cos(a) * d;
        cy = Math.sin(a) * d * 0.86;
        if (placed.every((o) => Math.hypot(o.x - cx, o.y - cy) > o.r + R + 34)) break;
      }
      placed.push({ x: cx, y: cy, r: R });
      const members: number[] = [];
      for (let tries = 0; members.length < n && tries < 400; tries++) {
        const ma = rnd() * Math.PI * 2;
        const mr = Math.sqrt(rnd()) * R;
        const x = cx + Math.cos(ma) * mr;
        const y = cy + Math.sin(ma) * mr;
        if (far(x, y, 23)) members.push(add(x, y, k + 1));
      }
      this.clusters.push({ cx, cy, r: 0, members, start: 0 });
    }

    // People in no group yet.
    const loose: number[] = [];
    for (let tries = 0; loose.length < 16 && tries < 2000; tries++) {
      const a = rnd() * Math.PI * 2;
      const d = 120 + Math.sqrt(rnd()) * 300;
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d * 0.86;
      const clear = this.clusters.every((c, i) => i === 0 || Math.hypot(c.cx - x, c.cy - y) > 34 + c.members.length * 3.4 + 18);
      if (clear && far(x, y, 34)) loose.push(add(x, y, -1));
    }

    for (const c of this.clusters) {
      let sx = 0;
      let sy = 0;
      for (const m of c.members) (sx += P[m]!.x), (sy += P[m]!.y);
      c.cx = sx / c.members.length;
      c.cy = sy / c.members.length;
      c.r = Math.max(...c.members.map((m) => Math.hypot(P[m]!.x - c.cx, P[m]!.y - c.cy))) + NODE * 2.1;
    }

    const link = (a: number, b: number, t0: number, dur: number, kind: Kind, width = 1) => this.links.push({ a, b, t0, dur, kind, width });

    // Chapter 1 to 2: each of the seven replies to or quotes you. The line runs from them to you.
    ring.forEach((m, i) => link(m, you, 0.16 + i * 0.085, 0.24, "ring"));

    // Chapter 2 to 3: groups close. Yours first, then the others by distance from you.
    [[0, 1], [1, 2], [3, 4], [4, 5], [6, 0]].forEach(([i, j], n) => link(ring[i!]!, ring[j!]!, 1.05 + n * 0.05, 0.16, "inner"));
    const order = this.clusters.slice(1).sort((a, b) => Math.hypot(a.cx, a.cy) - Math.hypot(b.cx, b.cy));
    order.forEach((c, k) => {
      c.start = 1.08 + k * 0.075;
      // Grow a tree from the member nearest you, then add a few short cross links.
      const ms = [...c.members];
      const seed = ms.reduce((best, m) => (Math.hypot(P[m]!.x, P[m]!.y) < Math.hypot(P[best]!.x, P[best]!.y) ? m : best), ms[0]!);
      const inTree = new Set([seed]);
      let step = 0;
      while (inTree.size < ms.length) {
        let best: [number, number, number] | null = null;
        for (const a of inTree)
          for (const b of ms) {
            if (inTree.has(b)) continue;
            const d = Math.hypot(P[a]!.x - P[b]!.x, P[a]!.y - P[b]!.y);
            if (!best || d < best[2]) best = [a, b, d];
          }
        link(best![0], best![1], c.start + step++ * 0.04, 0.14, "inner");
        inTree.add(best![1]);
      }
      let extra = 0;
      for (const a of ms)
        for (const b of ms) {
          if (a >= b || extra >= 2) continue;
          const d = Math.hypot(P[a]!.x - P[b]!.x, P[a]!.y - P[b]!.y);
          if (d < 34 && !this.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) link(a, b, c.start + step++ * 0.04, 0.14, "inner"), extra++;
        }
    });

    // Chapter 3 to 4: the groups join. Each links to its two nearest groups, through their closest members.
    const pairs = new Set<string>();
    const bridges: Array<[number, number, number]> = [];
    this.clusters.forEach((c, i) => {
      const near = this.clusters
        .map((o, j) => [j, Math.hypot(o.cx - c.cx, o.cy - c.cy)] as const)
        .filter(([j]) => j !== i)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 2);
      for (const [j] of near) {
        const key = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (pairs.has(key)) continue;
        pairs.add(key);
        let best: [number, number, number] | null = null;
        for (const a of c.members)
          for (const b of this.clusters[j]!.members) {
            if (P[a]!.you || P[b]!.you) continue;
            const d = Math.hypot(P[a]!.x - P[b]!.x, P[a]!.y - P[b]!.y);
            if (!best || d < best[2]) best = [a, b, d];
          }
        if (best) bridges.push([best[0], best[1], Math.min(Math.hypot(c.cx, c.cy), Math.hypot(this.clusters[j]!.cx, this.clusters[j]!.cy))]);
      }
    });
    bridges.sort((a, b) => a[2] - b[2]).forEach(([a, b], k) => link(a, b, 2.02 + k * 0.045, 0.16, "bridge"));
    loose.forEach((m, k) => {
      const near = P.map((q, i) => [i, Math.hypot(q.x - P[m]!.x, q.y - P[m]!.y)] as const)
        .filter(([i]) => i !== m && !loose.includes(i) && !P[i]!.you)
        .sort((a, b) => a[1] - b[1]);
      link(near[0]![0], m, 2.28 + k * 0.022, 0.14, "bridge");
      if (k % 3 === 0 && near[1]) link(near[1][0], m, 2.32 + k * 0.022, 0.14, "bridge");
    });

    for (const l of this.links) {
      const at = l.t0 + l.dur * 0.55;
      P[l.a]!.joinAt = Math.min(P[l.a]!.joinAt, at);
      P[l.b]!.joinAt = Math.min(P[l.b]!.joinAt, at);
    }

    // Ranks: more lines, more points (with a little spread). The three labelled people in your ring
    // are placed so their tiers read Legend, Gold and Stone; every tier then follows rankTier.
    const degree = new Map<number, number>();
    for (const l of this.links) for (const i of [l.a, l.b]) degree.set(i, (degree.get(i) ?? 0) + 1);
    const others = P.map((_, i) => i).filter((i) => !P[i]!.you && !LABELLED.some((k) => ring[k] === i));
    others.sort((a, b) => (degree.get(b) ?? 0) + P[b]!.depth - ((degree.get(a) ?? 0) + P[a]!.depth));
    const ranked = others.length + LABELLED.length;
    const goldSlot = Math.round((Math.ceil(ranked * 0.25) + Math.ceil(ranked * 0.45)) / 2);
    others.splice(1, 0, ring[LABELLED[0]]!);
    others.splice(goldSlot - 1, 0, ring[LABELLED[1]]!);
    others.push(ring[LABELLED[2]]!);
    others.forEach((i, r) => (P[i]!.tier = rankTier(r + 1, ranked)));

    ring.forEach((m, i) => {
      const kind = RING_KINDS[i]!;
      const weight = (SMART_ENGAGEMENT.tierWeight[P[m]!.tier] ?? 0) * SMART_ENGAGEMENT.kindWeight[kind];
      const l = this.links.find((x) => x.a === m && x.kind === "ring")!;
      l.width = 0.9 + weight * 0.24;
      P[m]!.tierAt = l.t0 + l.dur * 0.6;
    });
    for (const k of LABELLED) {
      const m = ring[k]!;
      const kind = RING_KINDS[k]!;
      this.repliers.push({ tier: P[m]!.tier, kind, weight: (SMART_ENGAGEMENT.tierWeight[P[m]!.tier] ?? 0) * SMART_ENGAGEMENT.kindWeight[kind] });
    }
    this.ringIdx = ring;

    this.half = Math.max(...P.map((q) => Math.max(Math.abs(q.x), Math.abs(q.y) / 0.86))) + NODE * 3.2;
  }

  private ringIdx: number[] = [];

  resize(w: number, h: number) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.compact = this.w / this.h < 0.85;
    const boxW = 2 * this.half;
    const boxH = 2 * this.half * 0.86;
    if (this.compact) {
      this.band(this.p);
    } else {
      this.zoneY = this.h;
      this.room = this.h;
      const size = Math.min(this.w * 0.38, this.h * 0.84);
      this.fit = size / Math.max(boxW, boxH);
      this.ax = this.w * 0.94 - (boxW * this.fit) / 2;
      this.ay = this.h * 0.5;
    }
    this.lastKey = "";
  }

  /** Sets the lower edge of the drawing's band for each chapter on narrow screens (see `zones`). */
  setZones(ys: number[]) {
    const next = ys.map((y) => Math.round(y));
    if (next.join() === this.zones.join()) return;
    this.zones = next;
    this.lastKey = "";
  }

  /** Narrow screens: lays the drawing out in the band above the copy at progress p. The band changes size
   *  between chapters while no copy is on screen (the old copy has left by 0.44, the new comes in at 0.6). */
  private band(p: number) {
    const boxW = 2 * this.half;
    const boxH = 2 * this.half * 0.86;
    // Clear of the stage's top edge as it closes into a tile (4% inset), with the RialFi label on the line.
    const top = 40;
    const z = this.zones;
    let edge = this.h * 0.48;
    if (z.length) {
      const i = Math.min(z.length - 1, Math.max(0, Math.floor(p)));
      const j = Math.min(z.length - 1, i + 1);
      edge = lerp(z[i]!, z[j]!, smooth(i + 0.42, i + 0.62, p));
    }
    this.zoneY = Math.min(this.h, Math.max(top + 120, edge));
    this.room = this.zoneY - top;
    const size = Math.min(this.w * 0.86, (this.room - 12) / 0.86);
    this.fit = size / Math.max(boxW, boxH);
    this.ax = this.w / 2;
    this.ay = top + this.room / 2 - 6;
  }

  /** How visible a point at screen height y is: 1 inside the band, fading to 0 at its lower edge. */
  private inBand(y: number) {
    return this.compact ? 1 - smooth(this.zoneY - 34, this.zoneY - 4, y) : 1;
  }

  setPointer(x: number, y: number) {
    this.px = x;
    this.py = y;
  }

  /** Camera for progress p: world point at the anchor, and zoom. */
  private camera(p: number) {
    const ring = this.clusters[0]!;
    const c = this.compact;
    if (c) this.band(p);
    const keys = [
      { x: 0, y: 0, z: this.fit * (c ? 3.6 : 5.2), dy: c ? -this.room * 0.06 : 0 },
      { x: ring.cx * 0.5, y: ring.cy * 0.5, z: this.fit * (c ? 2 : 2.9), dy: 0 },
      { x: 0, y: 0, z: this.fit * 1.28, dy: 0 },
      { x: 0, y: 0, z: this.fit, dy: 0 },
    ];
    const i = Math.min(2, Math.max(0, Math.floor(p)));
    const t = smooth(0, 1, p - i);
    const a = keys[i]!;
    const b = keys[i + 1]!;
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: Math.exp(lerp(Math.log(a.z), Math.log(b.z), t)), dy: lerp(a.dy, b.dy, t) };
  }

  private project(q: { x: number; y: number; depth: number }, cam: { x: number; y: number; z: number; dy: number }) {
    const par = (q.depth - 0.5) * 16;
    return { x: this.ax + (q.x - cam.x) * cam.z + this.px * par, y: this.ay + cam.dy + (q.y - cam.y) * cam.z + this.py * par };
  }

  /** The tile's box on screen, snapped to half pixels so its 1.25px line stays crisp, and its corner radius. */
  private tileRect(cam: { x: number; y: number; z: number; dy: number }) {
    const a = this.project({ x: -this.half, y: -this.half * 0.86, depth: 0.5 }, cam);
    const b = this.project({ x: this.half, y: this.half * 0.86, depth: 0.5 }, cam);
    const x = Math.round(a.x) + 0.5;
    const y = Math.round(a.y) + 0.5;
    const w = Math.round(b.x - a.x);
    const h = Math.round(b.y - a.y);
    return { x, y, w, h, r: Math.round(Math.min(w, h) * 0.12) };
  }

  /** Screen positions for the HTML labels: you, the three labelled repliers, your Circle, the RialFi tile. */
  anchors(): Anchor[] {
    const p = this.p;
    const cam = this.camera(p);
    const P = this.people;
    const you = this.project(P[0]!, cam);
    const u0 = NODE * P[0]!.size * cam.z;
    const out: Anchor[] = [{ x: you.x, y: you.y + u0 * 1.55, alpha: smooth(0.2, 0.7, this.intro) * (1 - smooth(1.6, 2.1, p)), ox: -0.5, oy: 0 }];
    for (const k of LABELLED) {
      const m = P[this.ringIdx[k]!]!;
      const s = this.project(m, cam);
      const u = NODE * m.size * cam.z;
      const left = m.x < 0;
      out.push({ x: s.x + (left ? -u * 0.9 : u * 0.9), y: s.y - u * 0.15, alpha: smooth(m.tierAt, m.tierAt + 0.15, p) * (1 - smooth(1.4, 1.7, p)), ox: left ? -1 : 0, oy: -0.5 });
    }
    const c = this.clusters[0]!;
    const top = this.project({ x: c.cx, y: c.cy - c.r, depth: 0.5 }, cam);
    out.push({ x: top.x, y: top.y - 6, alpha: smooth(1.45, 1.75, p) * (1 - smooth(2.2, 2.45, p)), ox: -0.5, oy: -1 });
    // The RialFi label sits on the tile's top edge, like a legend: it starts where the top-left corner's
    // curve ends and is centred on the line, which leaves a gap for it (see render).
    const t = this.tileRect(cam);
    out.push({ x: t.x + t.r, y: t.y, alpha: smooth(2.55, 2.72, p), ox: 0, oy: -0.5 });
    for (const a of out) a.alpha *= this.inBand(a.y);
    return out;
  }

  render() {
    const p = this.p;
    const key = `${p.toFixed(4)}|${this.intro.toFixed(3)}|${this.px.toFixed(3)}|${this.py.toFixed(3)}|${this.w}|${this.h}|${this.tileGap}|${this.zones.join()}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const ctx = this.ctx;
    const P = this.people;
    const cam = this.camera(p);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const pts = P.map((q) => this.project(q, cam));
    const intro = this.intro;
    // Strangers show faintly from the start; they brighten when a line reaches them.
    const strangerBase = 0.2 + 0.16 * smooth(0, 0.5, p);
    // How far from you the crowd is visible: only your neighbours at first, everyone by chapter 3.
    const reach = lerp(115, 900, smooth(0.05, 1.9, p));
    const tiersOn = smooth(2.45, 2.85, p);

    // Lines.
    ctx.lineCap = "round";
    for (const l of this.links) {
      const e = smooth(l.t0, l.t0 + l.dur, p);
      if (e <= 0) continue;
      const a = pts[l.a]!;
      const b = pts[l.b]!;
      const qa = P[l.a]!;
      const qb = P[l.b]!;
      const d = (qa.depth + qb.depth) / 2;
      let alpha = l.kind === "ring" ? 0.72 : 0.3 + 0.22 * d;
      alpha *= 1 - 0.45 * tiersOn;
      const colour = l.kind === "ring" ? mix(NEUTRAL, TIER_RGB[qa.tier] ?? NEUTRAL, smooth(qa.tierAt, qa.tierAt + 0.2, p) * 0.55) : LINE;
      ctx.strokeStyle = rgba(colour, alpha * intro);
      ctx.lineWidth = l.kind === "ring" ? l.width * Math.min(1.25, Math.max(0.8, cam.z / (this.fit * 2.3))) : 1;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(lerp(a.x, b.x, e), lerp(a.y, b.y, e));
      ctx.stroke();
    }

    // Circles: a dashed ring around each group while it is a group of its own; yours in teal.
    const circleAlpha = 1 - smooth(2.15, 2.5, p);
    if (circleAlpha > 0) {
      this.clusters.forEach((c, i) => {
        const prog = smooth(c.start + 0.18, c.start + 0.55, p);
        if (prog <= 0) return;
        const s = this.project({ x: c.cx, y: c.cy, depth: 0.5 }, cam);
        ctx.save();
        ctx.lineWidth = 1;
        if (i === 0) ctx.strokeStyle = rgba(TEAL, 0.75 * circleAlpha);
        else {
          ctx.setLineDash([3, 4]);
          ctx.strokeStyle = rgba(LINE, 0.32 * circleAlpha);
        }
        ctx.beginPath();
        ctx.arc(s.x, s.y, c.r * cam.z, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
        ctx.stroke();
        ctx.restore();
      });
    }

    // The RialFi tile, drawn closed around everyone: the same rounded square as the logo. The line starts
    // just after the RialFi label on the top edge, runs clockwise and ends where the label begins.
    const tile = smooth(2.55, 2.95, p);
    if (tile > 0) {
      const { x, y, w, h, r } = this.tileRect(cam);
      const tl = { x, y };
      const br = { x: x + w, y: y + h };
      const gap = Math.min(this.tileGap, w - 2 * r);
      const per = 2 * (w + h) - 8 * r + 2 * Math.PI * r - gap;
      ctx.save();
      ctx.strokeStyle = rgba([232, 227, 213], 0.62);
      ctx.lineWidth = 1.25;
      ctx.setLineDash([per * tile, per]);
      ctx.beginPath();
      ctx.moveTo(tl.x + r + gap, tl.y);
      ctx.lineTo(br.x - r, tl.y);
      ctx.arcTo(br.x, tl.y, br.x, tl.y + r, r);
      ctx.lineTo(br.x, br.y - r);
      ctx.arcTo(br.x, br.y, br.x - r, br.y, r);
      ctx.lineTo(tl.x + r, br.y);
      ctx.arcTo(tl.x, br.y, tl.x, br.y - r, r);
      ctx.lineTo(tl.x, tl.y + r);
      ctx.arcTo(tl.x, tl.y, tl.x + r, tl.y, r);
      ctx.stroke();
      ctx.restore();
    }

    // People, far ones first.
    const order = P.map((_, i) => i).sort((a, b) => P[a]!.depth - P[b]!.depth);
    for (const i of order) {
      const q = P[i]!;
      const s = pts[i]!;
      const u = NODE * q.size * cam.z;
      if (s.x < -u * 2 || s.x > this.w + u * 2 || s.y < -u * 2 || s.y > this.h + u * 2) continue;
      if (q.you) {
        const k = smooth(0, 0.6, intro);
        drawPerson(ctx, s.x, s.y + (1 - k) * u * 0.3, u, rgba(TEAL, k), null);
        continue;
      }
      // Entrance: nearer people first.
      const reveal = smooth(0.15 + Math.min(0.6, Math.hypot(q.x, q.y) / 900), 1, intro);
      const joined = smooth(q.joinAt - 0.04, q.joinAt + 0.1, p);
      const showTier = Math.max(smooth(q.tierAt, q.tierAt + 0.2, p), tiersOn);
      const colour = mix(NEUTRAL, TIER_RGB[q.tier] ?? NEUTRAL, showTier);
      const lit = (0.62 + 0.38 * q.depth) * joined;
      // Keep the copy's side of the screen clear of strangers.
      const clear = this.compact ? this.inBand(s.y) : smooth(this.w * 0.47, this.w * 0.57, s.x);
      const near = (1 - smooth(reach * 0.75, reach, Math.hypot(q.x, q.y))) * clear;
      const faint = strangerBase * (0.55 + 0.45 * q.depth) * (1 - joined) * near;
      if (faint > 0.01) drawPerson(ctx, s.x, s.y, u, null, rgba([163, 159, 148], faint * reveal));
      if (lit > 0.01) drawPerson(ctx, s.x, s.y, u, rgba(colour, lit * reveal), null);
    }

    // Narrow screens: erase what falls below the band, with a short fade, so the copy sits on plain ground.
    if (this.compact && this.zoneY < this.h) {
      const g = ctx.createLinearGradient(0, this.zoneY - 34, 0, this.zoneY - 4);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,1)");
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = g;
      ctx.fillRect(0, this.zoneY - 34, this.w, this.h - this.zoneY + 34);
      ctx.restore();
    }
  }

  dispose() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}

/** Head and shoulders, centred on (x, y), `u` pixels per unit. Filled, or outlined when `stroke` is given. */
function drawPerson(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, fill: string | null, stroke: string | null) {
  ctx.beginPath();
  ctx.arc(x, y - 0.46 * u, 0.34 * u, 0, Math.PI * 2);
  ctx.moveTo(x + 0.64 * u, y + 0.74 * u);
  ctx.ellipse(x, y + 0.74 * u, 0.64 * u, 0.58 * u, 0, 0, Math.PI, true);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1, 0.07 * u);
    ctx.stroke();
  }
}
