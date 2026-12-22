"use client";

/**
 * Campaign covers. Each one is drawn by hand as the mechanism its campaign asks creators to explain,
 * with labels and figures taken from Rialo's own posts (docs/research/rialo-deep-dive.md). Colours come
 * from the theme tokens, so a cover follows light and dark mode like the rest of the page.
 */
import { useId, type ReactNode } from "react";
import { cx } from "./ui";

type Tone = "cobalt" | "teal" | "amber" | "red" | "violet" | "silver" | "emerald";
const v = (n: string) => `var(--c-${n})`;
const W = 960;
const H = 400;

function Frame({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid slice" className={cx("block h-full w-full", className)}>
      <defs>
        <pattern id={`dots${id}`} width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="10" cy="10" r="1.2" style={{ fill: v("dot") }} />
        </pattern>
      </defs>
      <rect width={W} height={H} style={{ fill: v("sunken") }} />
      <rect width={W} height={H} fill={`url(#dots${id})`} />
      {children}
    </svg>
  );
}

function T({ x, y, children, size = 15, tone = "ink", weight = 500, mono, anchor }: { x: number; y: number; children: ReactNode; size?: number; tone?: string; weight?: number; mono?: boolean; anchor?: "start" | "middle" | "end" }) {
  return (
    <text x={x} y={y} textAnchor={anchor} style={{ fill: v(tone), fontSize: size, fontWeight: weight, letterSpacing: size > 40 ? "-0.03em" : "-0.01em", fontFamily: mono ? "var(--font-mono, ui-monospace, monospace)" : undefined }}>
      {children}
    </text>
  );
}

/** A labelled box. `tone` outlines it in the cover's colour; `fill` tints it. */
function Node({ x, y, w, h = 60, label, sub, tone, fill, mono, size = 16 }: { x: number; y: number; w: number; h?: number; label: ReactNode; sub?: ReactNode; tone?: Tone; fill?: boolean; mono?: boolean; size?: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={8} style={{ fill: fill && tone ? v(`${tone}-soft`) : v("surface"), stroke: tone ? v(tone) : v("line-strong"), strokeWidth: tone ? 1.75 : 1 }} />
      <T x={x + 16} y={sub ? y + h / 2 - 3 : y + h / 2 + 5.5} size={size} weight={600} mono={mono}>
        {label}
      </T>
      {sub && (
        <T x={x + 16} y={y + h / 2 + 18} size={12.5} tone="muted" weight={450}>
          {sub}
        </T>
      )}
    </g>
  );
}

function Arrow({ x1, y1, x2, y2, tone, dashed }: { x1: number; y1: number; x2: number; y2: number; tone?: Tone; dashed?: boolean }) {
  const a = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const c = tone ? v(tone) : v("muted");
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2 - 7 * Math.cos((a * Math.PI) / 180)} y2={y2 - 7 * Math.sin((a * Math.PI) / 180)} style={{ stroke: c, strokeWidth: 1.6, strokeDasharray: dashed ? "5 5" : undefined }} />
      <polygon points="0,0 -9,-4.5 -9,4.5" transform={`translate(${x2} ${y2}) rotate(${a})`} style={{ fill: c }} />
    </g>
  );
}

const Check = ({ x, y, tone }: { x: number; y: number; tone: Tone }) => (
  <g transform={`translate(${x} ${y})`}>
    <circle r="11" style={{ fill: v(tone) }} />
    <path d="M-5 0 L-1.5 3.5 L5 -3.5" style={{ fill: "none", stroke: v("surface"), strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" }} />
  </g>
);

const Lock = ({ x, y, tone }: { x: number; y: number; tone: Tone }) => (
  <g transform={`translate(${x} ${y})`} style={{ fill: "none", stroke: v(tone), strokeWidth: 1.8 }}>
    <rect x="-7" y="-2" width="14" height="11" rx="2" />
    <path d="M-4 -2 V-6 a4 4 0 0 1 8 0 V-2" />
  </g>
);

/* ---------------------------------------------------------------- covers */

function Rex() {
  return (
    <Frame label="REX: a transaction runs in Rialo VM in public while an ID goes into REX encrypted and only an attested yes comes out">
      <T x={60} y={58} size={13} tone="muted">Public execution in Rialo VM</T>
      <Node x={60} y={74} w={180} label="Transaction" sub="signed by you" />
      <Node x={330} y={74} w={220} label="Rialo VM" sub="RISC-V, SVM-compatible" />
      <Node x={720} y={74} w={180} label="State" sub="anyone can read it" />
      <Arrow x1={240} y1={104} x2={330} y2={104} />
      <Arrow x1={550} y1={104} x2={720} y2={104} />
      <T x={60} y={222} size={13} tone="violet" weight={600}>REX, confidential</T>
      <rect x={60} y={238} width={180} height={96} rx={8} style={{ fill: v("surface"), stroke: v("line-strong") }} />
      <Lock x={84} y={264} tone="violet" />
      <T x={102} y={270} size={16} weight={600}>Your ID</T>
      <T x={76} y={300} size={13} tone="muted" mono>0x9f3a…c41e</T>
      <T x={76} y={320} size={12} tone="muted">encrypted to the network</T>
      <rect x={300} y={226} width={300} height={120} rx={12} style={{ fill: v("violet-soft"), stroke: v("violet"), strokeWidth: 1.75 }} />
      <rect x={310} y={236} width={280} height={100} rx={8} style={{ fill: "none", stroke: v("violet"), strokeWidth: 1, strokeDasharray: "4 4" }} />
      <T x={330} y={280} size={34} weight={650}>REX</T>
      <T x={330} y={308} size={13} tone="muted">decrypts, checks, keeps nothing</T>
      <Arrow x1={240} y1={286} x2={300} y2={286} tone="violet" />
      <Node x={660} y={248} w={240} h={76} label="over 18: yes" sub="result, attested" tone="violet" />
      <Check x={872} y={286} tone="violet" />
      <Arrow x1={600} y1={286} x2={660} y2={286} tone="violet" />
      <Arrow x1={780} y1={248} x2={780} y2={134} tone="violet" />
    </Frame>
  );
}

function WebCalls() {
  const ys = [56, 170, 284];
  return (
    <Frame label="Web calls: a contract asks three sources, Rialo averages them and settles with a proof of the sources and the math">
      <Node x={50} y={164} w={170} h={72} label="settle()" sub="weather market" mono tone="teal" />
      {ys.map((y, i) => (
        <g key={y}>
          <Node x={320} y={y} w={190} label={`Source ${"ABC"[i]}`} sub="HTTPS call" />
          <Arrow x1={220} y1={200} x2={320} y2={y + 30} tone="teal" />
          <Arrow x1={510} y1={y + 30} x2={600} y2={184 + i * 16} />
        </g>
      ))}
      <Node x={600} y={170} w={140} label="Average" sub="in Rialo" />
      <Arrow x1={740} y1={200} x2={800} y2={200} tone="teal" />
      <Node x={800} y={170} w={120} label="Payout" tone="teal" fill />
      <Check x={622} y={290} tone="teal" />
      <T x={642} y={286} size={13.5} weight={600}>Proof of the sources</T>
      <T x={642} y={305} size={13.5} weight={600}>and of the math</T>
    </Frame>
  );
}

function Supermodular() {
  const bars = [
    { label: "Chain", h: 70 },
    { label: "+ feed", h: 120 },
    { label: "+ keeper", h: 176 },
    { label: "+ bridge", h: 240 },
  ];
  const base = 320;
  return (
    <Frame label="Supermodularity: each middleware layer stacks a markup on the price, while integrated parts are worth more together, 1 plus 1 equals 3">
      <T x={70} y={52} size={13} tone="muted">What an app pays when every layer adds its markup</T>
      {bars.map((b, i) => {
        const x = 70 + i * 92;
        const prev = i ? bars[i - 1]!.h : 0;
        return (
          <g key={b.label}>
            <rect x={x} y={base - prev} width={70} height={prev} style={{ fill: v("line-strong") }} />
            <rect x={x} y={base - b.h} width={70} height={b.h - prev} style={{ fill: i ? v("amber") : v("line-strong") }} />
            {i > 0 && (
              <T x={x + 35} y={base - b.h + 22} size={14} tone="surface" weight={650} anchor="middle">
                µ{i}
              </T>
            )}
            <T x={x + 35} y={base + 26} size={13} tone="muted" anchor="middle">
              {b.label}
            </T>
          </g>
        );
      })}
      <line x1={60} y1={base} x2={430} y2={base} style={{ stroke: v("ink"), strokeWidth: 1.2 }} />
      <T x={520} y={232} size={118} weight={650}>1 + 1 = 3</T>
      <T x={526} y={280} size={16} tone="muted">Parts that make each other stronger,</T>
      <T x={526} y={302} size={16} tone="muted">built into one chain.</T>
    </Frame>
  );
}

function P1337() {
  const cols = 38;
  const rows = 9;
  const tiles: ReactNode[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const h = (i * 2654435761) % 97;
      const on = h < 14;
      tiles.push(<rect key={i} x={24 + c * 24.2} y={36 + r * 24} width={20} height={20} rx={3} style={{ fill: on ? v("emerald") : v("surface"), opacity: on ? 0.35 + (h % 5) * 0.15 : 1, stroke: on ? "none" : v("line") }} />);
    }
  return (
    <Frame label="Project 1337: a wall of 1,337 stock tiles, each updated onchain about every 300 milliseconds from a live market feed">
      {tiles}
      <rect x={24} y={272} width={912} height={52} rx={8} style={{ fill: v("surface"), stroke: v("line-strong") }} />
      <T x={44} y={304} size={17} mono>{`{"symbol":"AAPL","price":225.43,"timestamp":1730840422333}`}</T>
      <T x={24} y={366} size={16} weight={600}>1,337 tiles, each updated onchain about every 300 ms</T>
      <T x={936} y={366} size={14} tone="muted" anchor="end">feed, smoothing, attested update, chain, screen</T>
    </Frame>
  );
}

function StakeForService() {
  const cx0 = 480;
  const cy0 = 200;
  const rx = 330;
  const ry = 132;
  const steps = [
    { a: -90, label: "Stake RLO", sub: "principal + validator" },
    { a: -18, label: "Route a share of yield", sub: "the routing fraction" },
    { a: 54, label: "ServicePaymaster", sub: "mints credits 1:1" },
    { a: 126, label: "Credits pay the gas", sub: "storage, scheduled runs" },
    { a: 198, label: "Providers paid in RLO", sub: "validators doing the work" },
  ];
  const pt = (deg: number) => [cx0 + rx * Math.cos((deg * Math.PI) / 180), cy0 + ry * Math.sin((deg * Math.PI) / 180)] as const;
  return (
    <Frame label="Stake-for-Service: staked RLO routes part of its yield to the ServicePaymaster, which mints credits that pay gas, and providers are paid in RLO">
      <ellipse cx={cx0} cy={cy0} rx={rx} ry={ry} style={{ fill: "none", stroke: v("cobalt"), strokeWidth: 1.6 }} />
      {steps.map((s, i) => {
        const mid = s.a + 36;
        const [mx, my] = pt(mid);
        const t = (mid * Math.PI) / 180;
        const rot = (Math.atan2(ry * Math.cos(t), -rx * Math.sin(t)) * 180) / Math.PI;
        return <polygon key={`a${i}`} points="0,0 -10,-5 -10,5" transform={`translate(${mx} ${my}) rotate(${rot})`} style={{ fill: v("cobalt") }} />;
      })}
      {steps.map((s, i) => {
        const [x, y] = pt(s.a);
        return (
          <g key={s.label}>
            <Node x={x - 105} y={y - 31} w={210} h={62} label={`${i + 1}  ${s.label}`} sub={s.sub} tone={i === 2 ? "cobalt" : undefined} fill={i === 2} size={15} />
          </g>
        );
      })}
      <T x={cx0} y={cy0 + 4} size={24} weight={650} anchor="middle">Yield pays the gas</T>
      <T x={cx0} y={cy0 + 28} size={14} tone="muted" anchor="middle">no top-ups</T>
    </Frame>
  );
}

function Prediction() {
  const k = 24; // px per $1M
  const x0 = 70;
  return (
    <Frame label="Prediction market attack: 10 million from rigged payouts plus 15 million from shorting the token, against 7.5 million lost on tokens held, leaves 17.5 million profit">
      <T x={x0} y={56} size={13} tone="muted">Rialo&apos;s example: a $500M token, ten markets of $10M</T>
      <T x={x0} y={96} size={14} weight={600}>Attacker gains</T>
      <rect x={x0} y={108} width={10 * k} height={56} rx={4} style={{ fill: v("red") }} />
      <T x={x0 + 14} y={142} size={15} tone="surface" weight={650}>Rigged payouts $10M</T>
      <rect x={x0 + 10 * k + 3} y={108} width={15 * k - 3} height={56} rx={4} style={{ fill: v("red"), opacity: 0.6 }} />
      <T x={x0 + 10 * k + 16} y={142} size={15} tone="surface" weight={650}>Short the token $15M</T>
      <T x={x0} y={208} size={14} weight={600}>Attacker loses</T>
      <rect x={x0} y={220} width={7.5 * k} height={56} rx={4} style={{ fill: v("line-strong") }} />
      <T x={x0 + 14} y={254} size={15} weight={650}>Tokens held $7.5M</T>
      <path d={`M${x0 + 7.5 * k} 300 V312 H${x0 + 25 * k} V300`} style={{ fill: "none", stroke: v("red"), strokeWidth: 1.6 }} />
      <T x={x0 + 7.5 * k} y={340} size={17} tone="red" weight={650}>$17.5M profit: lying pays</T>
      <line x1={700} y1={60} x2={700} y2={340} style={{ stroke: v("line-strong"), strokeDasharray: "4 5" }} />
      <T x={736} y={150} size={14} tone="muted">Rialo settles from</T>
      <T x={736} y={170} size={14} tone="muted">the primary source</T>
      <Node x={736} y={190} w={190} h={56} label="federalreserve.gov" mono size={14} tone="red" />
      <Check x={914} y={190} tone="red" />
    </Frame>
  );
}

function ReactiveRwa() {
  const y = 170;
  return (
    <Frame label="A bond on Rialo: coupons pay on schedule, a CPI print resets the yield, and a missed payment flags delinquency then escalates when the cure period ends">
      <T x={60} y={58} size={13} tone="muted">One bond, every step triggered onchain</T>
      <line x1={60} y1={y} x2={900} y2={y} style={{ stroke: v("ink"), strokeWidth: 1.4 }} />
      {[140, 400, 620].map((x) => (
        <g key={x}>
          <circle cx={x} cy={y} r={9} style={{ fill: v("teal") }} />
          <T x={x} y={y - 22} size={14} weight={600} anchor="middle">Coupon paid</T>
        </g>
      ))}
      <rect x={262} y={y - 10} width={20} height={20} transform={`rotate(45 272 ${y})`} style={{ fill: v("surface"), stroke: v("teal"), strokeWidth: 2 }} />
      <T x={272} y={y - 24} size={14} weight={600} anchor="middle">CPI print</T>
      <T x={272} y={y + 34} size={13} tone="muted" anchor="middle">yield resets</T>
      <circle cx={780} cy={y} r={9} style={{ fill: v("red") }} />
      <T x={780} y={y - 22} size={14} weight={600} anchor="middle">Payment missed</T>
      <path d={`M780 ${y + 9} V250 H520`} style={{ fill: "none", stroke: v("red"), strokeWidth: 1.6 }} />
      <Node x={360} y={226} w={160} h={48} label="Delinquent" tone="red" size={15} />
      <Arrow x1={360} y1={250} x2={300} y2={250} tone="red" dashed />
      <Node x={110} y={226} w={190} h={48} label="Cure period ends" size={15} />
      <Arrow x1={205} y1={274} x2={205} y2={320} tone="red" />
      <Node x={110} y={320} w={190} h={48} label="Escalate" tone="red" fill size={15} />
      <T x={900} y={360} size={13} tone="muted" anchor="end">no keeper bots, no manual pushes</T>
    </Frame>
  );
}

function ReactiveTx() {
  const blocks = ["Block N", "Block N+1", "Block N+2"];
  return (
    <Frame label="Reactive transactions: validators check a predicate at the end of each block, and when it becomes true the linked transaction runs in the next block">
      {blocks.map((b, i) => {
        const x = 60 + i * 300;
        const fired = i === 1;
        return (
          <g key={b}>
            <rect x={x} y={40} width={240} height={320} rx={10} style={{ fill: v("surface"), stroke: v("line-strong") }} />
            <T x={x + 18} y={70} size={15} weight={600}>{b}</T>
            {[0, 1, 2, 3].map((r) => {
              const trig = i === 2 && r === 0;
              return (
                <g key={r}>
                  <rect x={x + 18} y={88 + r * 42} width={204} height={30} rx={5} style={{ fill: trig ? v("amber-soft") : v("sunken"), stroke: trig ? v("amber") : "none", strokeWidth: 1.6 }} />
                  {trig && (
                    <T x={x + 32} y={108 + r * 42} size={14} mono>liquidate()</T>
                  )}
                </g>
              );
            })}
            <line x1={x + 18} y1={268} x2={x + 222} y2={268} style={{ stroke: v("line-strong"), strokeDasharray: "3 4" }} />
            <T x={x + 18} y={296} size={14} mono>{"collateral < min ?"}</T>
            <T x={x + 18} y={330} size={15} weight={650} tone={fired ? "amber" : "muted"}>{fired ? "true: enqueue" : i === 2 ? "done" : "false: wait"}</T>
          </g>
        );
      })}
      <path d="M 530 324 C 650 324, 590 103, 668 103" style={{ fill: "none", stroke: v("amber"), strokeWidth: 1.8 }} />
      <polygon points="0,0 -10,-5 -10,5" transform="translate(677 103)" style={{ fill: v("amber") }} />
    </Frame>
  );
}

function Scale() {
  return (
    <Frame label="SCALE: minting a task escrows the RLO, the worker agent delivers, a judge agent passes or fails it, and a missed deadline refunds the buyer">
      <rect x={40} y={128} width={210} height={150} rx={10} style={{ fill: v("surface"), stroke: v("violet"), strokeWidth: 1.75 }} />
      <T x={58} y={158} size={16} weight={650}>Mint a SCALE task</T>
      {["prompt", "RLO amount", "deadline", "judge agent"].map((s, i) => (
        <T key={s} x={58} y={186 + i * 22} size={13.5} tone="muted">{s}</T>
      ))}
      <Arrow x1={250} y1={203} x2={300} y2={203} tone="violet" />
      <Node x={300} y={173} w={150} label="Escrow" sub="RLO locked" />
      <Arrow x1={450} y1={203} x2={500} y2={203} />
      <Node x={500} y={173} w={160} label="Delivered" sub="by the worker" />
      <Arrow x1={660} y1={203} x2={710} y2={203} />
      <Node x={710} y={173} w={200} label="Judge agent" sub="checks quality" tone="violet" />
      <Arrow x1={810} y1={173} x2={810} y2={110} tone="violet" />
      <Node x={710} y={50} w={200} label="Pass: worker paid" tone="violet" fill size={15} />
      <Arrow x1={810} y1={233} x2={810} y2={296} />
      <Node x={710} y={296} w={200} label="Fail: refund" size={15} />
      <Arrow x1={375} y1={233} x2={375} y2={296} dashed />
      <Node x={300} y={296} w={240} label="Deadline passes: refund" size={15} />
      <g transform="translate(570 326)" style={{ fill: "none", stroke: v("muted"), strokeWidth: 1.6 }}>
        <circle r="12" />
        <path d="M0 -6 V0 L5 3" />
      </g>
    </Frame>
  );
}

function Gauss() {
  const kinds = "ttcttcttttct".split("");
  const cw = 58;
  const gap = 10;
  const x0 = 80;
  let o = 0;
  const outer: number[] = kinds.map((k) => (k === "t" ? o++ : -1));
  return (
    <Frame label="Gauss: the inner log holds every entry consensus orders, coordination included, and a deterministic sanitizer passes only client transactions to the outer log">
      <T x={x0} y={56} size={13} tone="muted">Inner log: everything consensus orders</T>
      {kinds.map((k, i) => {
        const x = x0 + i * (cw + gap);
        const cfg = k === "c";
        const to = outer[i]!;
        return (
          <g key={i}>
            <rect x={x} y={70} width={cw} height={44} rx={6} style={{ fill: cfg ? v("cobalt-soft") : v("surface"), stroke: cfg ? v("cobalt") : v("line-strong"), strokeWidth: cfg ? 1.6 : 1 }} />
            <T x={x + cw / 2} y={97} size={13} mono anchor="middle" tone={cfg ? "cobalt" : "ink"}>{cfg ? "cfg" : "tx"}</T>
            {cfg ? (
              <line x1={x + cw / 2} y1={114} x2={x + cw / 2} y2={176} style={{ stroke: v("cobalt"), strokeWidth: 1.2, strokeDasharray: "3 4" }} />
            ) : (
              <line x1={x + cw / 2} y1={114} x2={x0 + to * (cw + gap) + cw / 2} y2={276} style={{ stroke: v("line-strong"), strokeWidth: 1.2 }} />
            )}
          </g>
        );
      })}
      <rect x={x0 - 10} y={176} width={kinds.length * (cw + gap) + 10} height={44} rx={8} style={{ fill: v("surface"), stroke: v("cobalt"), strokeWidth: 1.75 }} />
      <T x={x0 + 8} y={204} size={15} weight={650}>Log sanitization, the same on every validator</T>
      {outer.filter((n) => n >= 0).map((n) => (
        <g key={n}>
          <rect x={x0 + n * (cw + gap)} y={276} width={cw} height={44} rx={6} style={{ fill: v("surface"), stroke: v("ink"), strokeWidth: 1.2 }} />
          <T x={x0 + n * (cw + gap) + cw / 2} y={303} size={13} mono anchor="middle">tx</T>
        </g>
      ))}
      <T x={x0} y={350} size={13} tone="muted">Outer log: only what execution sees</T>
    </Frame>
  );
}

function Fallback({ title }: { title: string }) {
  return (
    <Frame label={title}>
      <foreignObject x={56} y={56} width={W - 112} height={H - 112}>
        <p style={{ fontSize: 44, lineHeight: 1.05, fontWeight: 650, letterSpacing: "-0.03em", color: v("ink") }}>{title}</p>
      </foreignObject>
    </Frame>
  );
}

const COVERS: Record<string, () => ReactNode> = {
  "meet-rex": Rex,
  "web-calls-without-oracles": WebCalls,
  "supermodularity-explained": Supermodular,
  "project-1337-explained": P1337,
  "stake-for-service": StakeForService,
  "prediction-market-truth": Prediction,
  "reactive-rwa": ReactiveRwa,
  "reactive-tx-builder": ReactiveTx,
  "scale-agent-contracts": Scale,
  "gauss-reconfiguration": Gauss,
};

/** The cover for a campaign, at a 12:5 ratio. Campaigns without a drawn cover show their title. */
export function CampaignCover({ slug, title, className }: { slug: string; title: string; className?: string }) {
  const Cover = COVERS[slug];
  return (
    <div className={cx("aspect-[12/5] overflow-hidden rounded-[var(--radius-panel)] border border-line", className)}>
      {Cover ? <Cover /> : <Fallback title={title} />}
    </div>
  );
}
