import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * The Reputation Passport, built procedurally: a soulbound card that comes apart into the parts that
 * produce a score (four gates, three judges, three quality weights, the tier ladder), turns aside while
 * the tiers are read, then closes again. Driven by one number `p` in [0, 3]
 * (0 = card, 1 = exploded, 2 = turned aside, 3 = closed beside the call to action).
 */

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const seg = (p: number, a: number, b: number) => clamp01((p - a) / (b - a));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export type LayerKey = "gates" | "judges" | "quality" | "tier";
export const LABELLED: LayerKey[] = ["gates", "judges", "quality", "tier"];

const INK = 0x0d1219;
const TEAL = 0x46cdc2;
const COBALT = 0x7b92ff;

function roundedRect(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function slab(w: number, h: number, r: number, depth: number, bevel = 0.01) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w, h, r), { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 24 });
  g.translate(0, 0, -depth / 2);
  // Planar UVs over the face, so a canvas texture maps onto the front.
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / w + 0.5;
    uv[i * 2 + 1] = pos.getY(i) / h + 0.5;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

/** The engraved front of the Passport, drawn on a canvas. */
function faceTexture(font: string) {
  const W = 1024;
  const H = 1408;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0d1219";
  g.fillRect(0, 0, W, H);
  // fine guilloché waves
  for (let i = 0; i < 46; i++) {
    g.beginPath();
    for (let x = 0; x <= W; x += 8) {
      const y = 120 + i * 28 + Math.sin(x / 70 + i * 0.5) * 14 + Math.sin(x / 23 + i) * 3;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.strokeStyle = i % 3 ? "rgba(123,146,255,0.07)" : "rgba(70,205,194,0.09)";
    g.lineWidth = 2;
    g.stroke();
  }
  g.fillStyle = "#9ba5b0";
  g.font = `600 44px ${font}`;
  g.fillText("REPUTATION PASSPORT", 84, 140);
  g.font = `500 36px ${font}`;
  g.fillStyle = "#6f7883";
  g.fillText("Soulbound. Cannot be transferred.", 84, 196);
  // monogram
  g.font = `700 520px ${font}`;
  g.fillStyle = "#edf0f3";
  g.fillText("R", 70, 820);
  // rising bars, the RialFi mark
  const bars = [120, 210, 330];
  bars.forEach((h, i) => {
    g.fillStyle = i === 2 ? "#46cdc2" : i === 1 ? "rgba(237,240,243,0.8)" : "#edf0f3";
    const x = 640 + i * 100;
    g.beginPath();
    g.roundRect(x, 800 - h, 70, h, 14);
    g.fill();
  });
  // tier strip
  ["Stone", "Silver", "Gold", "Emerald", "Sapphire", "Legend"].forEach((t, i) => {
    const x = 84 + i * 146;
    g.fillStyle = i < 5 ? "#46cdc2" : "#edf0f3";
    g.beginPath();
    g.roundRect(x, 1040, 130, 12, 6);
    g.fill();
    g.fillStyle = i === 5 ? "#edf0f3" : "#6f7883";
    g.font = `500 26px ${font}`;
    g.fillText(t, x, 1100);
  });
  g.fillStyle = "#6f7883";
  g.font = `500 34px ${font}`;
  g.fillText("RIALFI  ON  RIALO", 84, 1290);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class PassportScene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.05, 80);
  private card = new THREE.Group();
  private layers: Record<string, THREE.Group> = {};
  private gateLights: THREE.Mesh[] = [];
  private judges: THREE.Mesh[] = [];
  private dust!: THREE.Points;
  private pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  private clock = new THREE.Clock();
  private width = 1;
  private height = 1;
  private dpr = Math.min(typeof window === "undefined" ? 1 : window.devicePixelRatio, 1.75);
  private frameTimes: number[] = [];
  private lastFrame = 0;
  p = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    pmrem.dispose();

    const key = new THREE.DirectionalLight(0xdfe6ff, 2.0);
    key.position.set(3, 4, 5);
    const rimT = new THREE.DirectionalLight(TEAL, 2.2);
    rimT.position.set(-4, 1, -3);
    const rimC = new THREE.DirectionalLight(COBALT, 1.6);
    rimC.position.set(4, -2, -2);
    this.scene.add(key, rimT, rimC, new THREE.AmbientLight(0xffffff, 0.12));

    this.build();
    this.buildDust();
    this.scene.add(this.card);
  }

  private build() {
    const font = getComputedStyle(document.body).fontFamily || "sans-serif";
    const ink = new THREE.MeshPhysicalMaterial({ color: INK, metalness: 0.7, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12 });
    const face = new THREE.MeshPhysicalMaterial({ map: faceTexture(font), metalness: 0.35, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x9fb2d8, metalness: 0, roughness: 0.08, transmission: 0.9, thickness: 0.2, ior: 1.4, transparent: true, opacity: 0.5 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xc9d0da, metalness: 1, roughness: 0.22 });
    const teal = new THREE.MeshStandardMaterial({ color: TEAL, emissive: TEAL, emissiveIntensity: 1.4, roughness: 0.3 });
    const cobalt = new THREE.MeshStandardMaterial({ color: COBALT, emissive: COBALT, emissiveIntensity: 0.9, metalness: 0.3, roughness: 0.25 });
    const ghost = new THREE.MeshBasicMaterial({ color: COBALT, wireframe: true, transparent: true, opacity: 0.35 });

    const W = 1.6;
    const H = 2.2;

    // Front plate: the engraved Passport face.
    const front = new THREE.Group();
    front.add(new THREE.Mesh(slab(W, H, 0.12, 0.04), [face, ink]));
    this.layers.face = front;

    // Four gates: a 2 by 2 grid of lit tiles on a glass sheet.
    const gates = new THREE.Group();
    gates.add(new THREE.Mesh(slab(W * 0.92, H * 0.92, 0.1, 0.012, 0.004), glass));
    const tile = slab(0.5, 0.5, 0.08, 0.05, 0.008);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(tile, steel);
      m.position.set((i % 2 ? 1 : -1) * 0.32, (i < 2 ? 1 : -1) * 0.32, 0.02);
      const light = new THREE.Mesh(new THREE.CircleGeometry(0.09, 32), teal);
      light.position.copy(m.position).setZ(0.05);
      gates.add(m, light);
      this.gateLights.push(light);
    }
    this.layers.gates = gates;

    // Three judges, with the two that join on disagreement drawn as wireframes.
    const judges = new THREE.Group();
    judges.add(new THREE.Mesh(slab(W * 0.92, H * 0.92, 0.1, 0.012, 0.004), glass));
    for (let i = 0; i < 5; i++) {
      const extra = i >= 3;
      const s = new THREE.Mesh(new THREE.SphereGeometry(extra ? 0.12 : 0.16, 40, 24), extra ? ghost : cobalt);
      const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
      s.position.set(Math.cos(a) * 0.48, Math.sin(a) * 0.48, 0.05);
      judges.add(s);
      this.judges.push(s);
    }
    judges.add(new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.008, 12, 96), steel));
    this.layers.judges = judges;

    // Quality: three bars whose lengths are the scoring weights (40%, 35%, 25%).
    const quality = new THREE.Group();
    quality.add(new THREE.Mesh(slab(W * 0.92, H * 0.92, 0.1, 0.012, 0.004), glass));
    [0.4, 0.35, 0.25].forEach((w, i) => {
      const len = w * 2.8;
      const bar = new THREE.Mesh(slab(len, 0.14, 0.07, 0.06, 0.01), i === 0 ? teal : cobalt);
      bar.position.set(-0.6 + len / 2, 0.35 - i * 0.35, 0.03);
      const track = new THREE.Mesh(slab(1.2, 0.14, 0.07, 0.02, 0.004), steel);
      track.position.set(0, 0.35 - i * 0.35, 0);
      quality.add(track, bar);
    });
    this.layers.quality = quality;

    // Tier ladder: six rising columns, Stone to Legend.
    const tier = new THREE.Group();
    tier.add(new THREE.Mesh(slab(W * 0.92, H * 0.92, 0.1, 0.012, 0.004), glass));
    for (let i = 0; i < 6; i++) {
      const h = 0.3 + i * 0.18;
      const col = new THREE.Mesh(slab(0.17, h, 0.05, 0.1, 0.01), i === 5 ? teal : steel);
      col.position.set(-0.55 + i * 0.22, -0.7 + h / 2, 0.04);
      tier.add(col);
    }
    this.layers.tier = tier;

    // Back plate with grooves.
    const back = new THREE.Group();
    back.add(new THREE.Mesh(slab(W, H, 0.12, 0.04), ink));
    for (let i = 0; i < 9; i++) {
      const groove = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 0.008, 0.01), steel);
      groove.position.set(0, -0.8 + i * 0.2, -0.03);
      back.add(groove);
    }
    this.layers.back = back;

    for (const k of ["face", "gates", "judges", "quality", "tier", "back"]) this.card.add(this.layers[k]!);
  }

  /** Closed and exploded z per layer, front to back. */
  private static STACK: Record<string, [number, number]> = {
    face: [0.05, 2.0],
    gates: [0.02, 1.0],
    judges: [0.0, 0.0],
    quality: [-0.02, -1.0],
    tier: [-0.04, -2.0],
    back: [-0.06, -2.9],
  };

  private buildDust() {
    const n = 900;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 18;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 10;
      pos[i * 3 + 2] = -3 - Math.random() * 10;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x9fdcd6, size: 0.03, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(this.dust);
  }

  setPointer(nx: number, ny: number) {
    this.pointer.tx = nx;
    this.pointer.ty = ny;
  }

  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  get portrait() {
    return this.width / this.height < 0.85;
  }

  /** Screen positions (CSS px) of the labelled layers, for the HTML labels. */
  labelPositions(dy = 1.15) {
    const v = new THREE.Vector3();
    return LABELLED.map((k) => {
      this.layers[k]!.getWorldPosition(v);
      v.y += dy * this.card.scale.x;
      v.project(this.camera);
      return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height };
    });
  }

  /** Lowers resolution when frames are slow, so low-end devices stay smooth. */
  private adapt() {
    const now = performance.now();
    if (this.lastFrame) this.frameTimes.push(now - this.lastFrame);
    this.lastFrame = now;
    if (this.frameTimes.length < 30) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    if (avg > 34 && this.dpr > 0.6) {
      this.dpr = Math.max(0.6, this.dpr * 0.75);
      this.renderer.setPixelRatio(this.dpr);
      this.renderer.setSize(this.width, this.height, false);
    }
  }

  render() {
    this.adapt();
    const t = this.clock.getElapsedTime();
    const p = this.p;
    const portrait = this.portrait;

    const explode = ease(seg(p, 0.05, 0.95)) * (1 - ease(seg(p, 1.15, 1.9)));
    const turn = ease(seg(p, 0.05, 0.95)) * (1 - ease(seg(p, 1.1, 1.8)));
    const aside = ease(seg(p, 1.15, 1.9)) * (1 - ease(seg(p, 2.15, 2.85)));
    const final = ease(seg(p, 2.15, 3));

    for (const [k, [closed, open]] of Object.entries(PassportScene.STACK)) {
      this.layers[k]!.position.z = lerp(closed, open, explode);
    }

    const sway = Math.sin(t * 0.5) * 0.14 * (1 - turn);
    this.card.rotation.y = lerp(sway - 0.28 * (1 - final) + 0.18 * final, -1.05, turn) + aside * 0.9;
    this.card.rotation.x = lerp(Math.cos(t * 0.4) * 0.05, 0.12, turn) - aside * 0.25;
    this.card.rotation.z = turn * 0.06 + aside * -0.18;

    const s = portrait ? 0.62 : 1;
    this.card.scale.setScalar(s * lerp(1, portrait ? 0.72 : 0.72, turn) * lerp(1, 0.85, aside));
    if (portrait) {
      this.card.position.x = 0;
      // Portrait: the card stays centred behind the copy (dimmed by the page) and drops below it only while taken apart.
      this.card.position.y = lerp(0.05, -1.05, turn);
    } else {
      this.card.position.x = lerp(1.05, 0.2, turn) + aside * 1.15 + final * 1.2 * (1 - aside);
      this.card.position.y = 0.24 * turn;
    }

    this.gateLights.forEach((l, i) => {
      (l.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.2 + Math.max(0, Math.sin(t * 2 - i * 0.6)) * 0.8;
    });
    this.judges.forEach((j, i) => (j.position.z = 0.05 + Math.sin(t * 1.4 + i) * 0.03));
    this.layers.judges!.rotation.z = t * 0.12 + p * 0.5;

    const dust = this.dust.material as THREE.PointsMaterial;
    dust.opacity = 0.25 + aside * 0.45;
    this.dust.rotation.y = t * 0.01 + p * 0.08;

    const baseZ = portrait ? 8.6 : 6.2;
    this.pointer.x += (this.pointer.tx - this.pointer.x) * 0.05;
    this.pointer.y += (this.pointer.ty - this.pointer.y) * 0.05;
    this.camera.position.set(this.pointer.x * 0.35, -this.pointer.y * 0.25, baseZ);
    this.camera.lookAt(this.pointer.x * 0.1, 0, 0);

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((mm) => {
        (mm as THREE.MeshPhysicalMaterial).map?.dispose();
        mm.dispose();
      });
    });
    this.renderer.dispose();
  }
}

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
