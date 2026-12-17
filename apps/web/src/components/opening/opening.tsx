"use client";

/* The landing's opening, after RialTycoon's (DAAPS IMORI): a pinned, scroll-scrubbed section in four chapters
   around one 3D object, here the Reputation Passport. Every figure on it comes from the API or the scoring code. */

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { SCORING, TIERS, TOP_TIER } from "@rialfi/core/client";
import type { Ranking } from "@/lib/api";
import { num, shortAddr, timeLeft } from "@/lib/format";
import { NumberTicker } from "@/components/fx";
import { Arrow, cx } from "@/components/ui";
import type { LayerKey, PassportScene } from "./passport-scene";

gsap.registerPlugin(ScrollTrigger);

export interface EpochNow {
  epochId: number;
  endsAt: string;
  totalSubmissions: number;
  activeCreators: number;
}

const CHAPTERS = 4;
const pad = (n: number) => String(n).padStart(2, "0");
const GROUND = "#0a0d12";
const DEEP = "#05070a";

const LABELS: Record<LayerKey, { title: string; detail: string }> = {
  gates: { title: "Four gates", detail: "About Rialo, accurate, rules kept, original" },
  judges: { title: "Three judges", detail: `Median score, 2 more past ${SCORING.escalationSpread} points apart` },
  quality: { title: "Quality out of 5", detail: `Accuracy ${Math.round(SCORING.qualWeights.tq * 100)}%, depth ${Math.round(SCORING.qualWeights.ep * 100)}%, media ${Math.round(SCORING.qualWeights.me * 100)}%` },
  tier: { title: "Tier by rank", detail: `Top ${TIERS[TOP_TIER]!.topPct}% are ${TIERS[TOP_TIER]!.name}` },
};
const LABEL_ORDER: LayerKey[] = ["gates", "judges", "quality", "tier"];

function useReducedMotion() {
  const [reduced, setReduced] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

const headerHeight = () => (document.querySelector("header") as HTMLElement | null)?.offsetHeight ?? 64;

export function Opening({ epoch, ranking, onConnect }: { epoch: EpochNow | null; ranking: Ranking | null; onConnect: () => void }) {
  const reduced = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const preloaderRef = useRef<HTMLDivElement>(null);
  const loadCountRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<ScrollTrigger | null>(null);
  const [active, setActive] = useState(0);
  const [progress, setProgress] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [gl, setGl] = useState(true);

  const top = ranking?.entries[0] ?? null;
  const topName = top ? (top.displayName ?? (top.xHandle ? `@${top.xHandle}` : shortAddr(top.address))) : null;

  useEffect(() => {
    if (reduced === null) return;
    const section = sectionRef.current!;
    const canvas = canvasRef.current!;
    const root = document.documentElement;
    let scene: PassportScene | null = null;
    let raf = 0;
    let visible = true;
    let alive = true;
    const proxy = { p: 0 };
    const setHeight = () => section.style.setProperty("--hdr", `${headerHeight()}px`);
    setHeight();

    const resize = () => {
      setHeight();
      scene?.resize(canvas.clientWidth || section.clientWidth, canvas.clientHeight || section.clientHeight);
    };

    const frame = () => {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      if (!scene || !visible || document.hidden) return;
      scene.p = proxy.p;
      scene.render();
      if (canvas.clientWidth / canvas.clientHeight < 0.85) {
        // On a phone the Passport sits behind the copy: dim it, except while it is taken apart in chapter 2.
        const clamp = (x: number) => Math.min(1, Math.max(0, x));
        const apart = clamp((proxy.p - 0.55) / 0.35) * (1 - clamp((proxy.p - 1.1) / 0.3));
        canvas.style.opacity = String(0.22 + 0.78 * apart);
      } else canvas.style.opacity = "";
      const lbl = labelsRef.current;
      if (lbl) {
        const pos = scene.labelPositions(-1.18);
        const show = Math.min(1, Math.max(0, (proxy.p - 0.7) / 0.25)) * (1 - Math.min(1, Math.max(0, (proxy.p - 1.1) / 0.2)));
        lbl.style.opacity = String(show);
        Array.from(lbl.children).forEach((el, i) => {
          const q = pos[i]!;
          (el as HTMLElement).style.transform = `translate3d(${q.x}px, ${q.y}px, 0)`;
        });
      }
    };

    const onPointer = (e: PointerEvent) => scene?.setPointer(e.clientX / window.innerWidth - 0.5, e.clientY / window.innerHeight - 0.5);

    const start = async () => {
      // Preloader: the counter reports real progress (fonts, then the 3D code, then the scene).
      const count = { v: 0 };
      const show = () => loadCountRef.current && (loadCountRef.current.textContent = String(Math.round(count.v)));
      if (!reduced) root.style.overflow = "hidden";
      const counter = gsap.to(count, { v: 40, duration: 0.5, ease: "power2.out", onUpdate: show });
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]);
      if (!alive) return;
      const mod = await import("./passport-scene").catch(() => null);
      if (!alive) return;
      counter.kill();
      gsap.to(count, { v: 75, duration: 0.3, ease: "power1.out", onUpdate: show });
      const hasGl = !!mod && mod.webglAvailable();
      setGl(hasGl);
      if (hasGl && mod) {
        try {
          scene = new mod.PassportScene(canvas);
          resize();
          scene.render();
        } catch {
          scene = null;
          setGl(false);
        }
      }
      await gsap.to(count, { v: 100, duration: 0.24, ease: "power1.out", onUpdate: show });
      if (!alive) return;
      root.style.overflow = "";
      setLoaded(true);
      ScrollTrigger.refresh();
      if (reduced) {
        scene?.render();
        return;
      }
      raf = requestAnimationFrame(frame);
      gsap
        .timeline()
        .to(preloaderRef.current, { opacity: 0, duration: 0.6, ease: "power2.out" })
        .from(canvas, { scale: 0.92, opacity: 0, duration: 0.7, ease: "power2.out" }, "-=0.3")
        .from("[data-hero-figure]", { opacity: 0, duration: 0.6, ease: "power2.out" }, "<")
        .from("[data-ch1] > *", { y: 16, opacity: 0, duration: 0.6, ease: "power2.out", stagger: 0.06 }, "-=0.45");
    };

    const ctx = gsap.context(() => {
      if (reduced) return;
      const tl = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: {
          trigger: section,
          pin: true,
          scrub: 1,
          start: () => `top ${headerHeight()}px`,
          end: () => "+=" + window.innerHeight * (CHAPTERS - 1),
          invalidateOnRefresh: true,
          snap: { snapTo: 1 / (CHAPTERS - 1), inertia: false, directional: false, duration: { min: 0.25, max: 0.6 }, delay: 0.05, ease: "power2.inOut" },
          onUpdate: (self) => {
            setProgress(self.progress);
            setActive(Math.round(self.progress * (CHAPTERS - 1)));
          },
        },
      });
      triggerRef.current = tl.scrollTrigger ?? null;
      tl.to(proxy, { p: 3, duration: 3 }, 0);
      tl.to(section, { backgroundColor: DEEP, duration: 0.45 }, 1.2);
      tl.to(section, { backgroundColor: GROUND, duration: 0.45 }, 2.2);
      tl.to("[data-hero-figure]", { yPercent: -18, opacity: 0, duration: 0.6 }, 0.05);
      tl.to("[data-ch1]", { opacity: 0, y: -24, duration: 0.3 }, 0.12);
      tl.fromTo("[data-ch2]", { opacity: 0, y: 32 }, { opacity: 1, y: 0, duration: 0.3 }, 0.6);
      tl.to("[data-ch2]", { opacity: 0, y: -24, duration: 0.25 }, 1.15);
      tl.fromTo("[data-ch3]", { opacity: 0, y: 32 }, { opacity: 1, y: 0, duration: 0.3 }, 1.62);
      tl.fromTo("[data-ch3-row]", { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 0.25, stagger: 0.05 }, 1.66);
      tl.to("[data-ch3]", { opacity: 0, y: -24, duration: 0.25 }, 2.15);
      tl.fromTo("[data-ch4]", { opacity: 0, y: 32 }, { opacity: 1, y: 0, duration: 0.3 }, 2.6);
    }, section);

    const io = new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting), { threshold: 0 });
    io.observe(section);
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointer);
    void start();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
      root.style.overflow = "";
      triggerRef.current = null;
      ctx.revert();
      scene?.dispose();
    };
  }, [reduced]);

  const goTo = (i: number) => {
    const st = triggerRef.current;
    if (!st) return document.getElementById(`chapter-${i + 1}`)?.scrollIntoView({ behavior: "smooth" });
    window.scrollTo({ top: st.start + (st.end - st.start) * (i / (CHAPTERS - 1)), behavior: "smooth" });
  };
  const skip = () => document.getElementById("after-intro")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  const stacked = reduced === true;
  const figure = top ? top.totalPoints : (epoch?.epochId ?? 0);

  return (
    <div className="dark -mt-8 [margin-inline:calc(50%-50vw)] sm:-mt-12">
    <section
      ref={sectionRef}
      aria-label="RialFi, how a post becomes a score"
      className={cx("relative w-full overflow-hidden text-[#edf0f3]", stacked ? "" : "h-[calc(100dvh-var(--hdr,64px))]")}
      style={{ backgroundColor: GROUND }}
    >
      <div aria-hidden className="fx-dots pointer-events-none absolute inset-0 opacity-70" />

      {/* The largest figure on the screen is real: rank #1's all-time points, or the current epoch before anyone is ranked. */}
      <div
        data-hero-figure
        aria-hidden
        className={cx("pointer-events-none flex select-none flex-col items-center justify-center md:items-start md:justify-start md:pl-[4vw] md:pt-[10vh]", stacked ? "absolute inset-x-0 top-0 h-dvh" : "absolute inset-0")}
      >
        <span className="num text-[26vw] font-semibold leading-none tracking-[-0.06em] text-[#1a222d] md:text-[17vw]">{num(figure, top ? 1 : 0)}</span>
      </div>

      <canvas ref={canvasRef} aria-hidden className={cx(stacked ? "absolute inset-x-0 top-0 h-dvh w-full" : "absolute inset-0 h-full w-full", !gl && "hidden")} />
      {!gl && <FallbackCard />}

      {!stacked && (
        <div ref={labelsRef} aria-hidden className="pointer-events-none absolute inset-0 z-10 hidden opacity-0 md:block">
          {LABEL_ORDER.map((k, i) => (
            <div key={k} className="absolute left-0 top-0 will-change-transform">
              <span className="num grid size-7 -translate-x-1/2 place-items-center rounded-[6px] border border-white/30 bg-[#0a0d12] text-xs font-semibold">{i + 1}</span>
            </div>
          ))}
        </div>
      )}

      <Chapter index={0} active={active} stacked={stacked}>
        <div data-ch1 className="flex h-full min-h-[calc(100dvh-10rem)] max-w-2xl flex-col justify-end pb-36 md:justify-center md:pb-0">
          <Link href="/leaderboard" className="inline-flex w-fit items-center gap-2 rounded-[6px] border border-white/15 bg-[#0a0d12] py-1 pl-1 pr-2.5 text-[13px] text-[#9ba5b0] transition-colors hover:border-white/35">
            <span className="rounded-[4px] bg-[#4fd1c5] px-1.5 py-0.5 text-xs font-semibold text-[#0a0d12]">{epoch ? `Epoch ${epoch.epochId}` : "Epoch"}</span>
            {epoch ? `Open, ${timeLeft(epoch.endsAt)}` : "Loading"}
            <Arrow />
          </Link>
          <h1 className="mt-6 text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.05em] sm:text-6xl lg:text-[76px]">Get your posts about Rialo scored, with the reasons.</h1>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-[#9ba5b0]">Paste a link to your post on X. Three AI judges score it and tell you why. Your points set your rank, your rank sets your tier.</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button onClick={onConnect} className="inline-flex h-12 items-center gap-2 rounded-[6px] bg-[#eef0f2] px-5 text-[15px] font-medium text-[#0a0d12] transition-opacity hover:opacity-85">
              Connect wallet <Arrow />
            </button>
            <Link href="/campaigns" className="inline-flex h-12 items-center rounded-[6px] px-5 text-[15px] font-medium ring-1 ring-inset ring-white/25 transition-colors hover:ring-white/50">
              See open campaigns
            </Link>
          </div>
          <p className="mt-6 text-sm text-[#6f7883]">{top ? `The large figure is ${topName}'s all-time points, rank #1 of ${num(ranking!.ranked)}.` : epoch ? `The large figure is the current epoch. Nobody is ranked yet.` : ""}</p>
        </div>
      </Chapter>

      <Chapter index={1} active={active} stacked={stacked}>
        <div data-ch2 className="pt-16 md:grid md:h-full md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] md:content-start md:items-end md:gap-10 md:pt-10">
          <h2 className="max-w-xl text-4xl tracking-[-0.04em] md:text-5xl">Four checks, three judges, one score.</h2>
          <p className="mt-4 max-w-md text-[#9ba5b0] md:mt-0">Every post passes through the same parts, read straight from the scoring code. The verdict comes back with the reason for each.</p>
          <ul className={cx("mt-6 grid grid-cols-2 gap-x-6 gap-y-4", stacked ? "md:col-span-2 md:grid-cols-4" : "md:absolute md:inset-x-6 md:bottom-24 md:grid-cols-4")}>
            {LABEL_ORDER.map((k, i) => (
              <li key={k} className="border-t border-white/15 pt-3">
                <p className="font-semibold">
                  {!stacked && <span className="num mr-2 hidden text-[#9ba5b0] md:inline">{i + 1}</span>}
                  {LABELS[k].title}
                </p>
                <p className="text-sm text-[#9ba5b0]">{LABELS[k].detail}</p>
              </li>
            ))}
          </ul>
        </div>
      </Chapter>

      <Chapter index={2} active={active} stacked={stacked} deep>
        <div data-ch3 className="flex h-full flex-col justify-center py-16">
          <h2 className="max-w-2xl text-4xl tracking-[-0.04em] md:text-6xl">What your tier opens</h2>
          {ranking && <p className="mt-3 text-sm text-[#9ba5b0] md:hidden"><span className="num text-[#eef0f2]">{num(ranking.ranked)}</span> {ranking.ranked === 1 ? "creator" : "creators"} ranked so far</p>}
          <ul className="mt-8 max-w-2xl">
            {[...TIERS]
              .filter((t) => t.id > 0)
              .reverse()
              .map((t) => (
                <li key={t.id} data-ch3-row className="grid gap-1 border-b border-white/10 py-3.5 md:grid-cols-[180px_1fr] md:items-baseline md:gap-6">
                  <span className="text-lg font-semibold">
                    {t.name} <span className="text-sm font-normal text-[#6f7883]">{t.topPct === 100 ? "everyone ranked" : `top ${t.topPct}%`}</span>
                  </span>
                  <span className="text-[#9ba5b0]">{t.perks}</span>
                </li>
              ))}
          </ul>
          <div className="mt-8 hidden md:absolute md:bottom-24 md:right-8 md:mt-0 md:block md:text-right">
            <span className="block text-5xl font-semibold tracking-[-0.04em] md:text-[96px] md:leading-none">{ranking ? <NumberTicker value={ranking.ranked} /> : <span className="num">0</span>}</span>
            <span className="text-sm text-[#9ba5b0] md:mt-3 md:block">{ranking?.ranked === 1 ? "creator ranked so far" : "creators ranked so far"}</span>
          </div>
        </div>
      </Chapter>

      <Chapter index={3} active={active} stacked={stacked}>
        <div data-ch4 className="flex h-full flex-col justify-end pb-36 md:justify-center md:pb-0">
          <div className="max-w-xl">
            <h2 className="text-4xl tracking-[-0.04em] md:text-6xl">Your wallet is your account.</h2>
            <p className="mt-5 max-w-md text-[17px] leading-relaxed text-[#9ba5b0]">
              One signature, no fee. Then connect X by posting a one-time code, with no X login. Your first post is free.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button onClick={onConnect} className="inline-flex h-12 items-center gap-2 rounded-[6px] bg-[#eef0f2] px-5 text-[15px] font-medium text-[#0a0d12] transition-opacity hover:opacity-85">
                Connect an EVM wallet <Arrow />
              </button>
              <button onClick={skip} className="inline-flex h-12 items-center rounded-[6px] px-5 text-[15px] font-medium ring-1 ring-inset ring-white/25 transition-colors hover:ring-white/50">
                How scoring works
              </button>
            </div>
            <dl className="mt-8 grid max-w-md grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-[#6f7883]">Posts this epoch</dt>
                <dd className="mt-1 text-2xl">{epoch ? <NumberTicker value={epoch.totalSubmissions} /> : <span className="num">0</span>}</dd>
              </div>
              <div>
                <dt className="text-[#6f7883]">Creators this epoch</dt>
                <dd className="mt-1 text-2xl">{epoch ? <NumberTicker value={epoch.activeCreators} /> : <span className="num">0</span>}</dd>
              </div>
            </dl>
          </div>
        </div>
      </Chapter>

      {!stacked && (
        <>
          <div className="absolute inset-x-0 top-0 z-40">
            <div className="h-[2px] w-full bg-white/10">
              <div className="h-full bg-[#4fd1c5]" style={{ width: `${progress * 100}%` }} />
            </div>
            <div className="mx-auto flex max-w-6xl justify-end px-4 pt-4 sm:px-6">
              <button onClick={skip} className="h-9 rounded-[6px] px-3.5 text-sm ring-1 ring-inset ring-white/25 transition-colors hover:bg-white hover:text-[#0a0d12]">
                Skip intro
              </button>
            </div>
          </div>
          <div className="absolute inset-x-0 bottom-0 z-40">
            <div className="mx-auto flex max-w-6xl items-center justify-between px-4 pb-24 sm:px-6 md:pb-6">
              <span className="num text-sm text-[#9ba5b0]" aria-live="polite">
                <span className="text-[#edf0f3]">{pad(active + 1)}</span> / {pad(CHAPTERS)}
              </span>
              <nav aria-label="Intro chapters" className="flex gap-1">
                {Array.from({ length: CHAPTERS }, (_, i) => (
                  <button key={i} onClick={() => goTo(i)} aria-label={`Go to chapter ${i + 1}`} aria-current={active === i} className="group flex h-10 items-center px-1">
                    <span className={cx("block h-[3px] rounded-full transition-[width,background-color] duration-300", active === i ? "w-10 bg-[#edf0f3]" : "w-5 bg-white/30 group-hover:bg-white/60")} />
                  </button>
                ))}
              </nav>
              <span className="hidden w-24 md:block" />
            </div>
          </div>
        </>
      )}

      {!loaded && reduced !== true && (
        <div ref={preloaderRef} className="fixed inset-0 z-[90] flex items-end justify-between bg-[#0a0d12] p-5 text-[#edf0f3] md:p-8" aria-label="Loading RialFi">
          <span className="font-display text-[19px] font-bold tracking-tight">RialFi</span>
          <span className="text-sm text-[#9ba5b0]">
            Loading the Passport <span ref={loadCountRef} className="num">0</span>%
          </span>
        </div>
      )}
    </section>
    </div>
  );
}

function Chapter({ index, active, stacked, deep = false, children }: { index: number; active: number; stacked: boolean; deep?: boolean; children: ReactNode }) {
  const isActive = stacked || index === active;
  const style: CSSProperties = stacked ? { backgroundColor: deep ? DEEP : "transparent" } : { visibility: isActive ? "visible" : "hidden", pointerEvents: isActive ? "auto" : "none" };
  return (
    <div id={`chapter-${index + 1}`} inert={!isActive} aria-hidden={!isActive} className={stacked ? "relative z-20 min-h-dvh py-20" : "absolute inset-0 z-20"} style={style}>
      <div className="relative mx-auto h-full w-full max-w-6xl px-4 sm:px-6">{children}</div>
    </div>
  );
}

/** Without WebGL: the Passport as a flat card, same colours. */
function FallbackCard() {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center md:justify-end md:pr-[14vw]" aria-hidden>
      <div className="relative h-80 w-56 rotate-[-8deg] rounded-[22px] border border-white/10 bg-[#0d1219] p-6 shadow-[0_40px_80px_-30px_#000] md:h-[26rem] md:w-72">
        <div className="text-xs text-[#9ba5b0]">Reputation Passport</div>
        <div className="mt-10 font-display text-8xl font-bold">R</div>
        <div className="absolute inset-x-6 bottom-8 grid grid-cols-6 gap-1">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={cx("h-1 rounded-full", i < 5 ? "bg-[#46cdc2]" : "bg-[#edf0f3]")} />
          ))}
        </div>
      </div>
    </div>
  );
}
