"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { api, mediaSrc } from "@/lib/api";
import { num } from "@/lib/format";
import { Avatar, TierChip } from "./fx";
import { Spinner, cx } from "./ui";

interface Hit {
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  tier: number;
  tierName: string;
  rank: number | null;
  totalPoints: number | null;
}

const LENS = "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.6-4.6";

function typing(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

/**
 * Creator search: a button in the header toggles a bar under it. Finds creators signed in with X by
 * username or display name. "/" or Ctrl/⌘ K opens it, arrows move, Enter opens the profile, Esc closes.
 */
export function CreatorSearch() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const path = usePathname();
  const listId = useId();

  const close = () => {
    setOpen(false);
    setQ("");
    setHits(null);
  };

  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  // Shortcuts open it from anywhere that is not a text field, and never over an open dialog.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      if (e.key === "Escape" && openRef.current) {
        close();
      } else if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (openRef.current) close();
        else setOpen(true);
      } else if (e.key === "/" && !typing(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  // Leaving the page closes it.
  useEffect(() => {
    close();
  }, [path]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => root.current && !root.current.contains(e.target as Node) && close();
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  useEffect(() => {
    const term = q.trim().replace(/^@/, "");
    if (!term) {
      setHits(null);
      setBusy(false);
      return;
    }
    setBusy(true);
    let live = true;
    const t = setTimeout(() => {
      api<{ results: Hit[] }>(`/v1/creators/search?q=${encodeURIComponent(term)}&limit=8`, { auth: false })
        .then((r) => {
          if (!live) return;
          setHits(r.results);
          setErr(false);
          setActive(0);
        })
        .catch(() => live && setErr(true))
        .finally(() => live && setBusy(false));
    }, 180);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return close();
    if (!hits?.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      router.push(`/u/${hits[active]!.handle}`);
      close();
    }
  };

  const term = q.trim().replace(/^@/, "");
  return (
    <div ref={root} className="contents">
      <button
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-label="Search creators"
        title="Search creators ( / )"
        className={cx(
          "grid size-9 place-items-center rounded-[var(--radius-control)] text-muted ring-1 ring-inset ring-line transition-colors duration-[120ms] hover:text-ink hover:ring-line-strong",
          open && "text-ink ring-line-strong",
        )}
      >
        <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
          <path d={LENS} />
        </svg>
      </button>
      {open && (
        <div className="fx-rise absolute inset-x-0 top-full border-b border-line bg-canvas shadow-[0_18px_40px_-24px_rgb(0_0_0/0.4)]">
          <div className="mx-auto max-w-2xl px-4 py-3 sm:px-6">
            <div className="flex h-11 items-center gap-3 rounded-[var(--radius-control)] bg-surface px-3 ring-1 ring-inset ring-line-strong focus-within:ring-ink/60">
              <svg viewBox="0 0 24 24" className="size-[18px] shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
                <path d={LENS} />
              </svg>
              <input
                ref={input}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKey}
                placeholder="Search creators by name or @username"
                aria-label="Search creators by name or username"
                role="combobox"
                aria-expanded={!!hits?.length}
                aria-controls={listId}
                aria-activedescendant={hits?.length ? `${listId}-${active}` : undefined}
                autoComplete="off"
                spellCheck={false}
                maxLength={40}
                className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted"
              />
              {busy ? <Spinner /> : <kbd className="code hidden rounded border border-line px-1.5 text-[11px] text-muted sm:block">Esc</kbd>}
            </div>
            {term && (
              <div className="mt-2 pb-1">
                {err ? (
                  <p className="px-1 py-3 text-sm text-muted">Search is not reachable right now. Try again in a moment.</p>
                ) : hits && hits.length === 0 && !busy ? (
                  <p className="px-1 py-3 text-sm text-muted">
                    Nobody signed in with X matches <b className="text-ink">{term}</b>.
                  </p>
                ) : (
                  <ul id={listId} role="listbox" aria-label="Creators" className="max-h-[min(60vh,26rem)] overflow-y-auto">
                    {hits?.map((h, i) => (
                      <li key={h.handle} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                        <Link
                          href={`/u/${h.handle}`}
                          onMouseEnter={() => setActive(i)}
                          onClick={close}
                          className={cx("flex items-center gap-3 rounded-[var(--radius-control)] px-2.5 py-2", i === active && "bg-sunken")}
                        >
                          <Avatar seed={h.handle} label={h.handle} src={mediaSrc(h.avatarUrl)} size={34} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{h.displayName ?? `@${h.handle}`}</span>
                            <span className="block truncate text-[13px] text-muted">@{h.handle}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="num hidden text-[13px] text-muted sm:inline">{h.rank ? `#${num(h.rank)}` : "Not ranked yet"}</span>
                            <TierChip tier={h.tier} name={h.tierName} />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
