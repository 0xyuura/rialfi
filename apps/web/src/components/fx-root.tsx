"use client";

import { useEffect } from "react";

/* Plays each `data-fx` entrance once, when its element first comes into view (DESIGN.md, revision 7).
   `data-in="1"` starts it; `data-in="done"` afterwards removes every entrance rule, so rows a reader adds later by
   filtering, searching or loading more appear at once. Content that mounts right after a click or a key press that
   was not a link is a toggle the reader made, and it appears at once too. Under reduced motion `html.fx` is never
   set, so nothing is hidden and nothing here runs. */

const SETTLE_MS: Record<string, number> = { frame: 1100, rows: 1300, cols: 1200, odo: 1500, title: 900 };

export function FxRoot() {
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
