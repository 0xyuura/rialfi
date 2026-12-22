import { useId, type ReactNode } from "react";

/*
 * Campaign banners (DESIGN.md, revision 8). A 25:6 strip in Rialo's own colours, always dark like Rialo's
 * site: the campaign's short name in Mona Sans at its widest on the left (the card crops from the left, as
 * Rally's banners do), and a line drawing of the idea on the right, in seafoam. The drawing moves only while
 * the card is hovered or focused (globals.css, .banner-*). Every name and drawing comes from the campaign's
 * own brief; nothing here is a picture of a product.
 */

const INK = "#e8e3d5";
const SEA = "#a9ddd3";
const DIM = "rgba(232,227,213,0.32)";

type Banner = { lines: string[]; art: () => ReactNode };

const flow = { strokeDasharray: "6 10", className: "banner-flow" } as const;

const BANNERS: Record<string, Banner> = {
  "meet-rex": {
    lines: ["REX"],
    art: () => (
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path d="M600 128H714" stroke={SEA} strokeWidth={2} {...flow} />
        <path d="M800 38 884 80 800 122 716 80Z" stroke={INK} strokeWidth={2} />
        <path d="M716 80V170L800 212V122M884 80V170L800 212" stroke={INK} strokeWidth={2} />
        <path d="M716 80 800 122 884 80" stroke={SEA} strokeWidth={2} />
        <rect x="829" y="142" width="28" height="24" rx="4" stroke={SEA} strokeWidth={2} fill="#010101" />
        <path d="M835 142v-8a8 8 0 0 1 16 0v8" stroke={SEA} strokeWidth={2} />
        <circle cx="843" cy="153" r="3.5" fill={SEA} className="banner-pulse" />
        {[0, 1, 2].map((i) => (
          <circle key={i} cx={620 + i * 30} cy="128" r="3.5" fill={i === 2 ? SEA : DIM} />
        ))}
      </g>
    ),
  },
  "web-calls-without-oracles": {
    lines: ["Web calls"],
    art: () => (
      <g fill="none" strokeLinecap="round">
        <rect x="604" y="104" width="54" height="30" rx="15" stroke={INK} strokeWidth={2} />
        <rect x="638" y="104" width="54" height="30" rx="15" stroke={SEA} strokeWidth={2} />
        <path d="M694 119C730 119 744 92 778 92" stroke={SEA} strokeWidth={2} {...flow} />
        <circle cx="856" cy="120" r="82" stroke={INK} strokeWidth={2} />
        <ellipse cx="856" cy="120" rx="34" ry="82" stroke={DIM} strokeWidth={1.5} />
        <ellipse cx="856" cy="120" rx="66" ry="82" stroke={DIM} strokeWidth={1.5} />
        <path d="M774 120H938M786 78H926M786 162H926" stroke={DIM} strokeWidth={1.5} />
        <circle cx="778" cy="92" r="5" fill={SEA} />
        <circle cx="900" cy="80" r="5" fill={SEA} className="banner-pulse" />
      </g>
    ),
  },
  "supermodularity-explained": {
    lines: ["1 + 1 = 3"],
    art: () => (
      <g fill="none">
        <circle cx="812" cy="120" r="118" stroke={DIM} strokeWidth={1.5} strokeDasharray="2 9" className="banner-spin" />
        <circle cx="760" cy="120" r="70" stroke={INK} strokeWidth={2} />
        <circle cx="864" cy="120" r="70" stroke={INK} strokeWidth={2} />
        <path d="M812 72.6A70 70 0 0 1 812 167.4 70 70 0 0 1 812 72.6Z" fill={SEA} fillOpacity={0.3} stroke={SEA} strokeWidth={2} />
      </g>
    ),
  },
  "project-1337-explained": {
    lines: ["Project", "1337"],
    art: () => {
      const c = [
        [70, 150, 110, 170],
        [60, 140, 92, 120],
        [80, 128, 102, 160],
        [46, 112, 70, 100],
        [52, 96, 84, 130],
        [30, 80, 54, 74],
        [20, 60, 40, 70],
      ];
      return (
        <g fill="none" strokeLinecap="round">
          <path d="M600 200H960" stroke={DIM} strokeWidth={1.5} />
          {c.map(([hi, lo, top, bot], i) => {
            const x = 626 + i * 52;
            const up = top! < bot!;
            return (
              <g key={i}>
                <path d={`M${x} ${hi}V${lo! + 50}`} stroke={DIM} strokeWidth={1.5} />
                <rect x={x - 10} y={Math.min(top!, bot!)} width="20" height={Math.abs(top! - bot!) + 18} rx="3" stroke={up ? SEA : INK} strokeWidth={2} fill={up ? SEA : "none"} fillOpacity={0.25} />
              </g>
            );
          })}
          <path d="M616 176 668 150 720 160 772 118 824 126 876 82 928 64" stroke={SEA} strokeWidth={2} {...flow} />
        </g>
      );
    },
  },
  "stake-for-service": {
    lines: ["Stake for", "service"],
    art: () => (
      <g fill="none" strokeLinecap="round">
        {[0, 1, 2, 3].map((i) => (
          <g key={i}>
            <path d={`M640 ${178 - i * 24}v-12M732 ${178 - i * 24}v-12`} stroke={INK} strokeWidth={2} />
            <ellipse cx="686" cy={166 - i * 24} rx="46" ry="13" stroke={i === 3 ? SEA : INK} strokeWidth={2} fill="#010101" />
          </g>
        ))}
        <path d="M640 178a46 13 0 0 0 92 0" stroke={INK} strokeWidth={2} />
        <path d="M748 120H828" stroke={SEA} strokeWidth={2} {...flow} />
        <path d="M886 52C904 88 932 104 932 140a46 46 0 0 1-92 0C840 112 870 96 886 52Z" stroke={SEA} strokeWidth={2} />
        <path d="M886 116c8 14 18 20 18 32a18 18 0 0 1-36 0c0-10 10-18 18-32Z" fill={SEA} fillOpacity={0.3} stroke={SEA} strokeWidth={1.5} className="banner-pulse" />
      </g>
    ),
  },
  "prediction-market-truth": {
    lines: ["Who", "settles?"],
    art: () => (
      <g fill="none" strokeLinecap="round">
        <rect x="620" y="66" width="128" height="44" rx="22" stroke={SEA} strokeWidth={2} fill={SEA} fillOpacity={0.2} />
        <rect x="620" y="130" width="128" height="44" rx="22" stroke={INK} strokeWidth={2} />
        <text x="684" y="96" textAnchor="middle" fill={SEA} fontSize="20" fontWeight="700" style={{ fontStretch: "110%" }}>
          Yes
        </text>
        <text x="684" y="160" textAnchor="middle" fill={INK} fontSize="20" fontWeight="700" style={{ fontStretch: "110%" }}>
          No
        </text>
        <path d="M842 88H762" stroke={SEA} strokeWidth={2} {...flow} />
        <path d="M852 44H920l26 26V196H852Z" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
        <path d="M920 44V70H946M868 98H928M868 120H928M868 142H912" stroke={DIM} strokeWidth={1.5} />
        <circle cx="898" cy="172" r="10" stroke={SEA} strokeWidth={2} className="banner-pulse" />
      </g>
    ),
  },
  "reactive-rwa": {
    lines: ["Reactive", "RWA"],
    art: () => {
      const wave = "M604 120C634 60 664 60 694 120S754 180 784 120 844 60 874 120 934 180 964 120";
      return (
        <g fill="none" strokeLinecap="round">
          <path d="M604 120H964" stroke={DIM} strokeWidth={1.5} />
          <path d={wave} stroke={INK} strokeWidth={2} />
          <path d={wave} stroke={SEA} strokeWidth={2.5} {...flow} />
          {[649, 829].map((x) => (
            <g key={x}>
              <path d={`M${x} 75V40`} stroke={DIM} strokeWidth={1.5} />
              <circle cx={x} cy="34" r="9" stroke={SEA} strokeWidth={2} fill={SEA} fillOpacity={0.25} />
            </g>
          ))}
          <circle cx="919" cy="34" r="9" stroke={SEA} strokeWidth={2} className="banner-pulse" />
        </g>
      );
    },
  },
  "reactive-tx-builder": {
    lines: ["Reactive", "tx"],
    art: () => (
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect x="610" y="78" width="110" height="84" rx="14" stroke={INK} strokeWidth={2} />
        <text x="665" y="130" textAnchor="middle" fill={INK} fontSize="30" fontWeight="700" style={{ fontStretch: "110%" }}>
          if
        </text>
        <path d="M728 120H818" stroke={SEA} strokeWidth={2} {...flow} />
        <path d="M806 110 818 120 806 130" stroke={SEA} strokeWidth={2} />
        <rect x="830" y="78" width="110" height="84" rx="14" stroke={SEA} strokeWidth={2} fill={SEA} fillOpacity={0.15} />
        <path d="M892 92 870 124H888L880 150 908 114H890Z" stroke={SEA} strokeWidth={2} fill={SEA} fillOpacity={0.4} className="banner-pulse" />
      </g>
    ),
  },
  "scale-agent-contracts": {
    lines: ["SCALE"],
    art: () => (
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="668" cy="92" r="24" stroke={INK} strokeWidth={2} />
        <path d="M624 176a44 40 0 0 1 88 0" stroke={INK} strokeWidth={2} />
        <circle cx="660" cy="90" r="3" fill={SEA} />
        <circle cx="676" cy="90" r="3" fill={SEA} />
        <path d="M730 104H836" stroke={SEA} strokeWidth={2} {...flow} />
        <path d="M836 140H730" stroke={DIM} strokeWidth={2} strokeDasharray="6 10" />
        <path d="M850 46H918l24 24V194H850Z" stroke={INK} strokeWidth={2} />
        <path d="M918 46V70H942M866 92H924M866 112H924M866 132H904" stroke={DIM} strokeWidth={1.5} />
        <circle cx="912" cy="166" r="13" stroke={SEA} strokeWidth={2} fill={SEA} fillOpacity={0.2} />
        <path d="M906 166l4 4 8-8" stroke={SEA} strokeWidth={2} className="banner-pulse" />
      </g>
    ),
  },
  "gauss-reconfiguration": {
    lines: ["Gauss"],
    art: () => {
      const nodes = Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
        return [810 + Math.cos(a) * 86, 120 + Math.sin(a) * 86] as const;
      });
      return (
        <g fill="none">
          <circle cx="810" cy="120" r="86" stroke={DIM} strokeWidth={1.5} />
          <g className="banner-spin">
            {nodes.map(([x, y], i) => (
              <line key={`l${i}`} x1={x} y1={y} x2={nodes[(i + 3) % 8]![0]} y2={nodes[(i + 3) % 8]![1]} stroke={DIM} strokeWidth={1} />
            ))}
            {nodes.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="9" stroke={i % 3 === 0 ? SEA : INK} strokeWidth={2} fill={i % 3 === 0 ? SEA : "#010101"} fillOpacity={i % 3 === 0 ? 0.35 : 1} />
            ))}
          </g>
          <circle cx="810" cy="120" r="18" stroke={SEA} strokeWidth={2} />
        </g>
      );
    },
  },
};

const FALLBACK: Banner["art"] = () => (
  <g fill="none">
    <circle cx="810" cy="120" r="80" stroke={INK} strokeWidth={2} />
    <circle cx="810" cy="120" r="110" stroke={DIM} strokeWidth={1.5} strokeDasharray="2 9" className="banner-spin" />
    <circle cx="890" cy="120" r="7" fill={SEA} />
  </g>
);

/** The words a banner shows: the campaign's short name, or its title cut to two short lines. */
function linesFor(slug: string, title: string) {
  if (BANNERS[slug]) return BANNERS[slug].lines;
  const words = title.split(/\s+/).slice(0, 4);
  return words.length <= 2 ? [words.join(" ")] : [words.slice(0, 2).join(" "), words.slice(2).join(" ")];
}

function hash(s: string) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** Where the light sits differs per campaign, so a grid of banners does not repeat one picture. */
const LIGHT = [
  [0.78, 0.42],
  [0.84, 0.62],
  [0.72, 0.3],
  [0.88, 0.5],
] as const;

export function CampaignBanner({ slug, title, className }: { slug: string; title: string; className?: string }) {
  const id = useId().replace(/:/g, "");
  const lines = linesFor(slug, title);
  const art = BANNERS[slug]?.art ?? FALLBACK;
  const [lx, ly] = LIGHT[hash(slug) % LIGHT.length]!;
  const big = lines.length === 1;
  const size = big ? (lines[0]!.length > 6 ? 76 : 92) : 62;
  return (
    <svg viewBox="0 0 1000 240" preserveAspectRatio="xMinYMid slice" role="img" aria-label={title} className={className}>
      <defs>
        <radialGradient id={`${id}l`} cx={lx} cy={ly} r="0.55" gradientTransform={`translate(${lx} ${ly}) scale(0.42 1) translate(${-lx} ${-ly})`}>
          <stop offset="0" stopColor={SEA} stopOpacity="0.26" />
          <stop offset="0.55" stopColor={SEA} stopOpacity="0.06" />
          <stop offset="1" stopColor={SEA} stopOpacity="0" />
        </radialGradient>
        <pattern id={`${id}g`} width="40" height="40" patternUnits="userSpaceOnUse" x={hash(slug) % 40}>
          <path d="M40 0H0V40" fill="none" stroke={INK} strokeOpacity="0.055" strokeWidth="1" />
        </pattern>
        <linearGradient id={`${id}f`} x1="0" x2="1">
          <stop offset="0.3" stopColor="#010101" stopOpacity="0.92" />
          <stop offset="0.6" stopColor="#010101" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="1000" height="240" fill="#010101" />
      <rect width="1000" height="240" fill={`url(#${id}g)`} />
      <rect width="1000" height="240" fill={`url(#${id}l)`} />
      <rect width="1000" height="240" fill={`url(#${id}f)`} />
      {art()}
      <text fill={INK} fontWeight="780" fontSize={size} letterSpacing={-size * 0.035} style={{ fontStretch: "125%" }}>
        {lines.map((l, i) => (
          <tspan key={i} x="72" y={big ? 120 + size * 0.36 : 112 + i * 64}>
            {l}
          </tspan>
        ))}
      </text>
    </svg>
  );
}
