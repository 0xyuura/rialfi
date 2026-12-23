"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Lenis from "lenis";

/* Plays each one-shot `data-fx` entrance (title, odo, seq, bar, ladder, reveal) once, when its element first
   comes into view; panels, cards and rows are scroll-driven in CSS instead (DESIGN.md, revision 9).
   `data-in="1"` starts it; `data-in="done"` afterwards removes every entrance rule, so rows a reader adds later by
   filtering, searching or loading more appear at once. Content that mounts right after a click or a key press that
   was not a link is a toggle the reader made, and it appears at once too. Under reduced motion `html.fx` is never
   set, so nothing is hidden and nothing here runs. */

const SETTLE_MS: Record<string, number> = { odo: 1700, title: 1100, seq: 900, bar: 1100, reveal: 1000 };

let lenis: Lenis | null = null;

/** Scrolling with weight (DESIGN.md, revision 9): Lenis eases each wheel or trackpad scroll over 1.7s with an
 *  exponential ease-out, a little slower than the wheel asks. Touch keeps the device's own scrolling. Off under
 *  reduced motion. */
function useSmoothScroll() {
  const path = usePathname();
  useEffect(() => {
    if (!document.documentElement.classList.contains("fx")) return;
    lenis = new Lenis({ duration: 1.7, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), wheelMultiplier: 0.85, smoothWheel: true, anchors: { offset: -88 } });
    let id = requestAnimationFrame(function raf(time) {
      lenis?.raf(time);
      id = requestAnimationFrame(raf);
    });
    return () => {
      cancelAnimationFrame(id);
      lenis?.destroy();
      lenis = null;
    };
  }, []);
  // A new page starts at the top, without easing back from where the last one was.
  useEffect(() => {
    lenis?.scrollTo(0, { immediate: true, force: true });
  }, [path]);
}

/** Scrolls to a position or an element with the same weight as the wheel, or at once when smooth scrolling is off. */
export function glideTo(target: number | HTMLElement, opts: { offset?: number; duration?: number } = {}) {
  if (lenis) return lenis.scrollTo(target, { offset: opts.offset ?? 0, duration: opts.duration ?? 2.2, force: true });
  const top = typeof target === "number" ? target : target.getBoundingClientRect().top + window.scrollY + (opts.offset ?? 0);
  window.scrollTo({ top, behavior: document.documentElement.classList.contains("fx") ? "smooth" : "auto" });
}

export function FxRoot() {
  useSmoothScroll();
  useEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains("fx")) return;
    let lastToggle = -1e9;
    const onInput = (e: Event) => {
      const t = e.target as Element | null;
      if (!t?.closest?.("a[href]")) lastToggle = performance.now();
    };
    addEventListener("pointerdown", onInput, true);
    addEventListener("keydown", onInput, true);

    const settle = (el: Element) => {
      const kinds = (el.getAttribute("data-fx") ?? "").split(" ");
      if (!kinds.some((k) => k in SETTLE_MS)) return; // scroll-driven kinds never take data-in="done"
      const ms = Math.max(900, ...kinds.map((k) => SETTLE_MS[k] ?? 0));
      window.setTimeout(() => el.setAttribute("data-in", "done"), ms);
    };
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          io.unobserve(e.target);
          e.target.setAttribute("data-in", "1");
          settle(e.target);
        }
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    const take = (el: Element) => {
      if (el.hasAttribute("data-in")) return;
      if (performance.now() - lastToggle < 700) el.setAttribute("data-in", "done");
      else io.observe(el);
    };
    const scan = (node: Element | Document) => {
      if (node instanceof Element && node.matches("[data-fx]")) take(node);
      node.querySelectorAll("[data-fx]:not([data-in])").forEach(take);
    };
    scan(document);
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        // React can turn an existing element into a board (a skeleton becoming the loaded panel): that is an attribute change.
        if (r.type === "attributes") (r.target as Element).hasAttribute("data-fx") && take(r.target as Element);
        else r.addedNodes.forEach((n) => n instanceof Element && scan(n));
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-fx"] });
    return () => {
      mo.disconnect();
      io.disconnect();
      removeEventListener("pointerdown", onInput, true);
      removeEventListener("keydown", onInput, true);
    };
  }, []);
  return null;
}
