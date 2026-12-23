"use client";

/* The landing's opening: a pinned, scroll-scrubbed section in four chapters around one drawing, people going
   from one person alone to one network inside RialFi. The crowd is an illustration; the rules it shows and
   every figure in the copy come from the scoring code or the API.
   Motion (DESIGN.md, revision 9): a long, heavy scrub with no snapping, about 1.6 screens of scrolling per
   chapter. Headlines change by Mona Sans' width axis: each word rises out of its own line condensed and opens
   to the expanded cut, and leaves the same way upward. Body copy comes into focus rather than sliding in. At
   the end the dark stage closes into a rounded tile, the way the drawing closes the RialFi tile around everyone. */

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { SMART_ENGAGEMENT, TIERS } from "@rialfi/core/client";
import { api, type Circles, type Ranking, type SnapshotStatus } from "@/lib/api";
import { NumberTicker } from "@/components/fx";
import { Arrow, cx } from "@/components/ui";
import { glideTo } from "@/components/fx-root";
import { NetworkScene, type Replier } from "./network-scene";

gsap.registerPlugin(ScrollTrigger);

const CHAPTERS = 4;
/** Screens of scrolling per chapter, and for the hold plus the closing of the stage at the end. */
const SCREENS_PER_CHAPTER = 1.6;
const HOLD = 0.35;
const CLOSE = 0.6;
const STAGE_OPEN = "inset(0% 0% 0% 0% round 0px)";
const STAGE_SHUT = "inset(4% 3% 4% 3% round 28px)";
const GROUND = "#010101";

/** Tier text colours on the dark ground; the same values the drawing uses. */
const TIER_TEXT: Record<number, string> = { 1: "#7d8792", 2: "#b8c4d3", 3: "#efb553", 4: "#63d18f", 5: "#8396ff", 6: "#b49dff" };
const LADDER = TIERS.filter((t) => t.id > 0);
const fmtWeight = (w: number) => (Number.isInteger(w) ? String(w) : w.toFixed(1));

function useMedia(query: string) {
  const [matches, setMatches] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** The opening is told still, as stacked chapters, when motion is reduced or the screen is too short for a
 *  pinned stage (a phone held sideways): there the copy alone would not fit one screen. */
function useStillOpening() {
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const short = useMedia("(max-height: 500px)");
  return reduced === null || short === null ? null : reduced || short;
}

const headerHeight = () => (document.querySelector("header") as HTMLElement | null)?.offsetHeight ?? 64;
/** Height of the bottom tab bar on phones and tablets; 0 where it is hidden. The stage runs under it. */
const tabBarHeight = () => (document.querySelector("[data-tabbar]") as HTMLElement | null)?.offsetHeight ?? 0;

export function Opening({ status, ranking, onConnect }: { status: SnapshotStatus | null; ranking: Ranking | null; onConnect: () => void }) {
  const reduced = useStillOpening();
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<ScrollTrigger | null>(null);
  const [active, setActive] = useState(0);
  const [repliers, setRepliers] = useState<Replier[]>([]);
  const [circles, setCircles] = useState<Circles | null>(null);

  useEffect(() => {
    let alive = true;
    api<Circles>("/v1/circles")
      .then((c) => alive && setCircles(c))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (reduced === null) return;
    const section = sectionRef.current!;
    const canvas = canvasRef.current!;
    let scene: NetworkScene | null = null;
    let raf = 0;
    let visible = true;
    let alive = true;
    const proxy = { p: reduced ? 3 : 0 };
    const setHeight = () => {
      section.style.setProperty("--hdr", `${headerHeight()}px`);
      section.style.setProperty("--tab", `${tabBarHeight()}px`);
    };
    setHeight();

    try {
      scene = new NetworkScene(canvas);
      setRepliers(scene.repliers);
    } catch {
      scene = null;
    }

    // Size the bitmap to the canvas's own box. The stacked (reduced motion) canvas is one screen tall,
    // never the whole section, and it is drawn once, so redraw it after every resize.
    let lastSize = "";
    const resize = () => {
      setHeight();
      if (!scene) return;
      const r = canvas.getBoundingClientRect();
      const w = r.width || section.clientWidth;
      const h = reduced ? Math.min(r.height || window.innerHeight, window.innerHeight) : r.height || section.clientHeight;
      const key = `${Math.round(w)}x${Math.round(h)}`;
      if (key === lastSize) return;
      lastSize = key;
      scene.resize(Math.round(w), Math.round(h));
      measureZone();
      if (reduced) {
        scene.render();
        placeLabels();
      }
    };

    // On narrow screens the drawing keeps above the copy: its band ends just over the top of each chapter's
    // copy, measured from the layout (the headline boxes do not move; only their words do).
    const measureZone = () => {
      if (!scene) return;
      // Stacked, the drawing sits behind the first chapter only.
      const top = canvas.getBoundingClientRect().top;
      const tops = (reduced ? [1] : [1, 2, 3, 4]).map((n) => {
        const h = section.querySelector<HTMLElement>(`[data-ch${n}] [data-head]`);
        return h ? h.getBoundingClientRect().top - top - 16 : 0;
      });
      if (!tops.every((t) => t > 0)) return;
      scene.setZones(tops);
      if (reduced) scene.render();
    };

    const placeLabels = () => {
      const lbl = labelsRef.current;
      if (!lbl || !scene) return;
      const tileLabel = lbl.querySelector<HTMLElement>("[data-tile-label]");
      if (tileLabel && scene.tileGap !== tileLabel.offsetWidth) {
        scene.tileGap = tileLabel.offsetWidth;
        scene.render();
      }
      const pos = scene.anchors();
      const W = lbl.clientWidth;
      Array.from(lbl.children).forEach((el, i) => {
        const q = pos[i];
        if (!q) return;
        const e = el as HTMLElement;
        e.style.opacity = q.alpha.toFixed(3);
        if (q.alpha <= 0) return;
        // Keep every label inside the screen.
        const w = e.offsetWidth;
        const h = e.offsetHeight;
        const x = Math.round(Math.min(W - w - 8, Math.max(8, q.x + q.ox * w)));
        e.style.transform = `translate3d(${x}px, ${Math.round(q.y + q.oy * h)}px, 0)`;
      });
    };

    const frame = () => {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      if (!scene || !visible || document.hidden) return;
      scene.p = proxy.p;
      scene.render();
      placeLabels();
    };

    // Parallax follows a mouse only: a finger on a phone would make the drawing jump on every touch.
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "mouse") scene?.setPointer(e.clientX / window.innerWidth - 0.5, e.clientY / window.innerHeight - 0.5);
    };

    resize();
    if (scene) {
      scene.p = proxy.p;
      if (reduced) {
        scene.intro = 1;
        scene.render();
        placeLabels();
      } else {
        raf = requestAnimationFrame(frame);
        gsap.to(scene, { intro: 1, duration: 1.6, ease: "power2.out", delay: 0.15 });
      }
    }

    const ctx = gsap.context(() => {
      if (reduced) return;
      const words = (sel: string) => gsap.utils.toArray<HTMLElement>(`${sel} [data-w]`);
      const soft = (sel: string) => gsap.utils.toArray<HTMLElement>(`${sel} > :not([data-head])`);
      const WIDE = "125%";
      const NARROW = "75%";
      // Phones get the focus change as a fade only: a blur filter on every line costs frames there.
      const phone = window.matchMedia("(max-width: 767px)").matches;
      const blur = (px: number) => (phone ? "blur(0px)" : `blur(${px}px)`);
      // Chapter 1 arrives on load: the headline opens word by word, the rest comes into focus.
      gsap.fromTo(words("[data-ch1]"), { yPercent: 108, fontStretch: NARROW }, { yPercent: 0, fontStretch: WIDE, duration: 1.25, ease: "expo.out", stagger: 0.045, delay: 0.2 });
      gsap.fromTo(soft("[data-ch1]"), { opacity: 0, filter: blur(10) }, { opacity: 1, filter: "blur(0px)", duration: 1.1, ease: "power2.out", stagger: 0.08, delay: 0.45 });

      const tl = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: {
          trigger: section,
          pin: true,
          scrub: 1.6,
          start: () => `top ${headerHeight()}px`,
          end: () => "+=" + (section.offsetHeight + headerHeight()) * SCREENS_PER_CHAPTER * (CHAPTERS - 1 + HOLD + CLOSE),
          invalidateOnRefresh: true,
        },
      });
      triggerRef.current = tl.scrollTrigger ?? null;
      tl.to(proxy, { p: 3, duration: 3 }, 0);
      // Out: words fold upward into their lines and narrow; copy loses focus. In: the reverse, from below.
      const leave = (sel: string, at: number) => {
        tl.to(words(sel), { yPercent: -108, fontStretch: NARROW, duration: 0.2, stagger: 0.015, ease: "power2.in" }, at);
        tl.to(soft(sel), { opacity: 0, filter: blur(8), duration: 0.18, stagger: 0.02 }, at - 0.04);
      };
      const enter = (sel: string, at: number) => {
        tl.fromTo(words(sel), { yPercent: 108, fontStretch: NARROW }, { yPercent: 0, fontStretch: WIDE, duration: 0.26, stagger: 0.02, ease: "power3.out" }, at);
        tl.fromTo(soft(sel), { opacity: 0, filter: blur(10) }, { opacity: 1, filter: "blur(0px)", duration: 0.22, stagger: 0.03 }, at + 0.06);
      };
      leave("[data-ch1]", 0.24);
      enter("[data-ch2]", 0.6);
      tl.fromTo("[data-ch2-row]", { opacity: 0, filter: blur(6) }, { opacity: 1, filter: "blur(0px)", duration: 0.14, stagger: 0.03 }, 0.72);
      leave("[data-ch2]", 1.24);
      enter("[data-ch3]", 1.6);
      leave("[data-ch3]", 2.24);
      enter("[data-ch4]", 2.6);
      tl.fromTo("[data-ch4-tier]", { opacity: 0, filter: blur(6) }, { opacity: 1, filter: "blur(0px)", duration: 0.12, stagger: 0.03 }, 2.7);
      // The stage closes into a tile.
      tl.fromTo(stageRef.current, { clipPath: STAGE_OPEN }, { clipPath: STAGE_SHUT, duration: CLOSE, ease: "power2.inOut" }, 3 + HOLD);
      tl.to("[data-edge]", { opacity: 1, duration: CLOSE * 0.6 }, 3 + HOLD + CLOSE * 0.4);
      // The chapter shown follows the drawing (the scrubbed playhead), not the raw scroll position.
      let last = 0;
      tl.eventCallback("onUpdate", () => {
        const t = Math.min(3, tl.time());
        const i = Math.round(t);
        if (i !== last) setActive((last = i));
      });
    }, section);

    const ro = new ResizeObserver(() => resize());
    ro.observe(canvas);
    const copy = new ResizeObserver(() => measureZone());
    section.querySelectorAll("[data-head], [data-head] ~ *").forEach((el) => copy.observe(el));
    document.fonts?.ready.then(() => alive && measureZone());
    const io = new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting), { threshold: 0 });
    io.observe(section);
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointer);
    ScrollTrigger.refresh();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      copy.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
      triggerRef.current = null;
      ctx.revert();
      if (scene) gsap.killTweensOf(scene);
      scene?.dispose();
    };
  }, [reduced]);

  const toScoring = () => {
    const el = document.getElementById("how");
    if (el) glideTo(el, { offset: -96 });
  };
  const stacked = reduced === true;
  const quote = SMART_ENGAGEMENT.kindWeight.quote;
  const reply = SMART_ENGAGEMENT.kindWeight.reply;

  return (
    <div className="dark -mt-8 [margin-inline:calc(50%-50vw)] sm:-mt-12">
      <section
        ref={sectionRef}
        aria-label="RialFi, from one person to one network"
        data-opening
        className={cx("relative w-full text-[#e8e3d5]", stacked ? "" : "h-[calc(100svh-var(--hdr,64px))]")}
      >
        <div ref={stageRef} className={stacked ? "relative" : "absolute inset-0 overflow-hidden"} style={{ backgroundColor: GROUND, clipPath: stacked ? undefined : STAGE_OPEN }}>
        <canvas ref={canvasRef} aria-hidden className={cx(stacked ? "absolute inset-x-0 top-0 h-dvh w-full" : "absolute inset-0 h-full w-full")} />

        {/* Labels that follow the drawing: you, three replies with their real weight, your Circle, the RialFi tile. */}
        <div ref={labelsRef} aria-hidden className={cx("pointer-events-none absolute inset-0 z-10", stacked && "hidden")}>
          <div className="absolute left-0 top-0 opacity-0 will-change-transform">
            <span className="block rounded-full bg-[#a9ddd3] px-2 py-0.5 text-xs font-semibold text-[#010101]">You</span>
          </div>
          {repliers.map((r, i) => (
            <div key={i} className="absolute left-0 top-0 opacity-0 will-change-transform">
              <span className="block whitespace-nowrap rounded-[4px] border border-white/10 bg-[#010101] px-2 py-1 text-xs text-[#a39f94]">
                <span style={{ color: TIER_TEXT[r.tier] }} className="font-semibold">
                  {TIERS[r.tier]?.name}
                </span>{" "}
                {r.kind}, weight <span className="num font-semibold text-[#e8e3d5]">{fmtWeight(r.weight)}</span>
              </span>
            </div>
          ))}
          <div className="absolute left-0 top-0 opacity-0 will-change-transform">
            <span className="block whitespace-nowrap text-xs font-semibold text-[#a9ddd3]">Your Circle</span>
          </div>
          <div data-tile-label className="absolute left-0 top-0 opacity-0 will-change-transform">
            <span className="flex h-5 items-center gap-1.5 whitespace-nowrap bg-[#010101] px-2 text-[13px] font-semibold leading-none tracking-[-0.02em]">
              <LogoTile /> RialFi
            </span>
          </div>
        </div>

        <Chapter index={0} active={active} stacked={stacked}>
          <div data-ch1 className="flex h-full min-h-[calc(100dvh-10rem)] max-w-2xl [@media(max-height:500px)]:max-w-[58%] flex-col justify-end pb-[calc(var(--tab,0px)+1.5rem)] md:landscape:justify-center md:landscape:pb-0">
            <h1 data-head className="text-[clamp(2rem,9.6vw,2.6rem)] font-semibold leading-[1.02] tracking-[-0.05em] sm:text-6xl lg:text-[76px] [@media(max-height:500px)]:text-5xl">
              <Words text="Get your posts about Rialo scored, with the reasons." />
            </h1>
            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-[#a39f94] sm:mt-5 sm:text-lg">Paste a link to your post on X. Three AI judges score it and tell you why. Your points set your rank, your rank sets your tier.</p>
            <div className="mt-6 flex flex-wrap items-center gap-2.5 sm:mt-8 sm:gap-3">
              <button onClick={onConnect} className="inline-flex h-11 items-center gap-2 rounded-full bg-[#e8e3d5] px-4 text-sm font-medium sm:h-12 sm:px-5 sm:text-[15px] text-[#010101] transition-opacity hover:opacity-85">
                Connect wallet <Arrow />
              </button>
              <Link href="/campaigns" className="inline-flex h-11 items-center rounded-full px-4 text-sm font-medium ring-1 sm:h-12 sm:px-5 sm:text-[15px] ring-inset ring-white/25 transition-colors hover:ring-white/50">
                See open campaigns
              </Link>
            </div>
          </div>
        </Chapter>

        <Chapter index={1} active={active} stacked={stacked}>
          <div data-ch2 className="flex h-full max-w-xl flex-col justify-end pb-[calc(var(--tab,0px)+1.5rem)] md:landscape:justify-center md:landscape:pb-0">
            <h2 data-head className="text-[clamp(1.75rem,8vw,2rem)] leading-[1.05] tracking-[-0.04em] sm:text-4xl md:text-5xl">
              <Words text="Replies from other creators count." />
            </h2>
            <p className="mt-3 max-w-md text-[15px] leading-normal text-[#a39f94] md:mt-4 md:text-[17px] md:leading-relaxed">
              When a ranked creator replies to or quotes your post on X, it adds to your mindshare. Their tier sets the weight. A reply counts {reply} of a quote.
            </p>
            <ul className="mt-5 grid max-w-md grid-cols-6 md:mt-7 border-t border-white/15">
              {LADDER.map((t) => (
                <li key={t.id} data-ch2-row className="pt-3">
                  <span className="block truncate text-[11px] font-medium sm:text-xs" style={{ color: TIER_TEXT[t.id] }}>
                    {t.name}
                  </span>
                  <span className="num mt-1 block text-xl font-semibold sm:text-2xl">{fmtWeight((SMART_ENGAGEMENT.tierWeight[t.id] ?? 0) * quote)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-[#8c897f]">Weight of one quote, by the tier of whoever wrote it. {Math.round(SMART_ENGAGEMENT.mindshareWeight * 100)}% of mindshare comes from these.</p>
          </div>
        </Chapter>

        <Chapter index={2} active={active} stacked={stacked}>
          <div data-ch3 className="flex h-full max-w-xl flex-col justify-end pb-[calc(var(--tab,0px)+1.5rem)] md:landscape:justify-center md:landscape:pb-0">
            <h2 data-head className="text-[clamp(1.75rem,8vw,2rem)] leading-[1.05] tracking-[-0.04em] sm:text-4xl md:text-5xl">
              <Words text="Answer each other, and you share a Circle." />
            </h2>
            <p className="mt-3 max-w-md text-[15px] leading-normal text-[#a39f94] md:mt-4 md:text-[17px] md:leading-relaxed">
              A Circle is everyone joined by a chain of replies and quotes that RialFi has recorded. The leaderboard lists every Circle with its members and their points.
            </p>
            <dl className="mt-5 grid max-w-sm grid-cols-2 gap-6 border-t border-white/15 pt-4 md:mt-7">
              <div>
                <dt className="text-sm text-[#8c897f]">Circles so far</dt>
                <dd className="mt-1 text-3xl font-semibold tracking-[-0.03em]">{circles ? <NumberTicker value={circles.circles.length} /> : <span className="num">0</span>}</dd>
              </div>
              <div>
                <dt className="text-sm text-[#8c897f]">Creators in one</dt>
                <dd className="mt-1 text-3xl font-semibold tracking-[-0.03em]">{circles ? <NumberTicker value={circles.linkedCreators} /> : <span className="num">0</span>}</dd>
              </div>
            </dl>
          </div>
        </Chapter>

        <Chapter index={3} active={active} stacked={stacked}>
          <div data-ch4 className="flex h-full max-w-xl flex-col justify-end pb-[calc(var(--tab,0px)+1.5rem)] md:landscape:justify-center md:landscape:pb-0">
            <h2 data-head className="text-[clamp(1.75rem,8vw,2rem)] leading-[1.05] tracking-[-0.04em] sm:text-4xl md:text-5xl">
              <Words text="One board for everyone." />
            </h2>
            <p className="mt-4 hidden max-w-md text-[#a39f94] sm:block md:text-[17px] md:leading-relaxed">
              Every ranked creator sits on the same leaderboard, synced every 6 hours. Your rank sets your tier. Connect a wallet with one signature and no fee, then sign in with X.
            </p>
            <ul className="mt-5 flex max-w-md flex-wrap gap-x-4 gap-y-2 text-sm md:mt-6">
              {[...LADDER].reverse().map((t) => (
                <li key={t.id} data-ch4-tier className="flex items-center gap-1.5">
                  <span aria-hidden className="size-2 rounded-[2px]" style={{ backgroundColor: TIER_TEXT[t.id] }} />
                  <span className="font-medium">{t.name}</span>
                  <span className="text-[#8c897f]">{t.topPct === 100 ? "rest" : `top ${t.topPct}%`}</span>
                </li>
              ))}
            </ul>
            <div className="mt-6 flex flex-wrap gap-3 md:mt-7">
              <button onClick={onConnect} className="inline-flex h-11 items-center gap-2 rounded-full bg-[#e8e3d5] px-4 text-sm font-medium sm:h-12 sm:px-5 sm:text-[15px] text-[#010101] transition-opacity hover:opacity-85">
                Connect an EVM wallet <Arrow />
              </button>
              <button onClick={toScoring} className="hidden h-12 items-center rounded-full px-5 text-[15px] font-medium ring-1 ring-inset ring-white/25 transition-colors hover:ring-white/50 sm:inline-flex">
                How scoring works
              </button>
            </div>
            <dl className="mt-8 hidden max-w-md grid-cols-3 gap-4 text-sm md:grid">
              <div>
                <dt className="text-[#8c897f]">Ranked now</dt>
                <dd className="mt-1 text-2xl">{ranking ? <NumberTicker value={ranking.ranked} /> : <span className="num">0</span>}</dd>
              </div>
              <div>
                <dt className="text-[#8c897f]">Posts scored</dt>
                <dd className="mt-1 text-2xl">{status ? <NumberTicker value={status.scoredPosts} /> : <span className="num">0</span>}</dd>
              </div>
              <div>
                <dt className="text-[#8c897f]">Creators scored</dt>
                <dd className="mt-1 text-2xl">{status ? <NumberTicker value={status.activeCreators} /> : <span className="num">0</span>}</dd>
              </div>
            </dl>
          </div>
        </Chapter>

        {/* The tile's edge: it shows as the stage closes, so the closing reads on a dark page too. */}
        {!stacked && <div data-edge aria-hidden className="pointer-events-none absolute z-30 rounded-[28px] border border-white/20 opacity-0" style={{ inset: "4% 3%" }} />}
        </div>
      </section>
    </div>
  );
}

function Chapter({ index, active, stacked, children }: { index: number; active: number; stacked: boolean; children: ReactNode }) {
  const isActive = stacked || index === active;
  const style: CSSProperties = stacked ? {} : { visibility: isActive ? "visible" : "hidden", pointerEvents: isActive ? "auto" : "none" };
  return (
    <div id={`chapter-${index + 1}`} inert={!isActive} aria-hidden={!isActive} className={stacked ? "relative z-20 min-h-dvh py-20" : "absolute inset-0 z-20"} style={style}>
      <div className="relative mx-auto h-full w-full max-w-6xl px-4 sm:px-6">{children}</div>
    </div>
  );
}

/** A headline set word by word for the width-axis change. Each word sits in a cell sized by an invisible copy at
 *  the resting width, so the line never rewraps while a word is narrower; screen readers get the sentence once. */
function Words({ text }: { text: string }) {
  const parts = text.split(" ");
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {parts.map((w, i) => (
          <Fragment key={i}>
            <span className="fx-word">
              <span className="fx-ghost">{w}</span>
              <span data-w className="fx-live">
                {w}
              </span>
            </span>
            {i < parts.length - 1 ? " " : null}
          </Fragment>
        ))}
      </span>
    </>
  );
}

/** The logo tile at label size, on the dark ground. */
function LogoTile() {
  return (
    <span className="grid size-5 place-items-center rounded-[4px] bg-[#e8e3d5]">
      <svg viewBox="0 0 16 16" className="size-3.5" fill="#010101">
        <circle cx="4.2" cy="6.2" r="2" />
        <path d="M.8 13.4a3.4 3.2 0 0 1 6.8 0z" />
        <path d="M6.4 6.2h3.2" stroke="#010101" strokeWidth="1.2" />
        <circle cx="11.8" cy="6.2" r="2" fill="#23705f" />
        <path d="M8.4 13.4a3.4 3.2 0 0 1 6.8 0z" fill="#23705f" />
      </svg>
    </span>
  );
}
