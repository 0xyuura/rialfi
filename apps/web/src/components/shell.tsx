"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useWallet } from "@/lib/wallet";
import { shortAddr } from "@/lib/format";
import { Button, Modal, Notice, cx } from "./ui";
import { ConnectXModal } from "./connect-x";

/** Five navigation items: the blueprint's four plus Ranking, which tiers now follow. */
const NAV = [
  { href: "/", label: "Home", icon: "M4 10.5 12 4l8 6.5V20H14.5v-5.5h-5V20H4z" },
  { href: "/campaigns", label: "Campaigns", icon: "M4 5.5h16M4 12h16M4 18.5h10" },
  { href: "/submit", label: "Submit", icon: "M12 5v14M5 12h14" },
  { href: "/ranking", label: "Ranking", icon: "M5 20v-6M12 20V5M19 20v-10" },
  { href: "/passport", label: "Passport", icon: "M6.5 3.5h11v17h-11zM9.5 16.5h5M12 8a2.25 2.25 0 1 0 0 4.5A2.25 2.25 0 0 0 12 8z" },
] as const;

function Icon({ d, className = "size-5" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

const SUN = "M12 4v1.5M12 18.5V20M4 12h1.5M18.5 12H20M6.3 6.3l1.1 1.1M16.6 16.6l1.1 1.1M6.3 17.7l1.1-1.1M16.6 7.4l1.1-1.1M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z";
const MOON = "M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z";
const SCREEN = "M4 5.5h16v10H4zM9 19.5h6M12 15.5v4";

type Theme = "light" | "dark" | "system";
const THEMES: Array<{ id: Theme; label: string; icon: string }> = [
  { id: "light", label: "Light", icon: SUN },
  { id: "dark", label: "Dark", icon: MOON },
  { id: "system", label: "Match system", icon: SCREEN },
];
const media = () => window.matchMedia("(prefers-color-scheme: dark)");
function applyTheme(t: Theme) {
  document.documentElement.classList.toggle("dark", t === "dark" || (t === "system" && media().matches));
}

/** Light, dark, or follow the operating system. Stored per browser; the boot script in layout.tsx applies it before paint. */
function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => {
    const saved = (localStorage.getItem("rialfi.theme") as Theme | null) ?? "system";
    setTheme(saved);
  }, []);
  useEffect(() => {
    if (theme !== "system") return;
    const mq = media();
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);
  const choose = (t: Theme) => {
    setTheme(t);
    localStorage.setItem("rialfi.theme", t);
    applyTheme(t);
  };
  return (
    <div role="radiogroup" aria-label="Theme" className="flex items-center rounded-[var(--radius-control)] border border-line p-0.5">
      {THEMES.map((t) => (
        <button
          key={t.id}
          role="radio"
          aria-checked={theme === t.id}
          aria-label={t.label}
          title={t.label}
          onClick={() => choose(t.id)}
          className={cx("grid size-7 place-items-center rounded transition-colors", theme === t.id ? "bg-sunken text-ink" : "text-faint hover:text-ink")}
        >
          <Icon d={t.icon} className="size-4" />
        </button>
      ))}
    </div>
  );
}

export function ConnectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const w = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const go = async (kind: "injected" | "burner" | "walletconnect", rdns?: string) => {
    setBusy(rdns ?? kind);
    setErr(null);
    try {
      await w.connect(kind, rdns);
      onClose();
    } catch (e) {
      const m = (e as Error).message.split("\n")[0] ?? "Could not connect";
      setErr(/reject|denied|cancel|reset|closed/i.test(m) ? "The request was cancelled in the wallet." : m);
    } finally {
      setBusy(null);
    }
  };
  const option = "flex w-full items-center gap-3 rounded-[var(--radius-control)] border border-line p-3.5 text-left transition-colors hover:border-cobalt disabled:pointer-events-none disabled:opacity-50";
  const connecting = <span className="font-normal text-muted"> connecting…</span>;
  return (
    <Modal open={open} onClose={onClose} title="Connect a wallet">
      <p className="text-sm text-muted">Your EVM wallet is your RialFi account. Connecting asks for one signature. It is not a transaction and costs nothing.</p>
      <div className="mt-5 space-y-2">
        {w.browserWallets.map((b) => (
          <button key={b.rdns} onClick={() => go("injected", b.rdns)} disabled={!!busy} className={option}>
            {b.icon ? (
              // eslint-disable-next-line @next/next/no-img-element -- data: icon supplied by the wallet itself
              <img src={b.icon} alt="" className="size-8 shrink-0 rounded-md" />
            ) : (
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sunken text-sm font-semibold text-muted">{b.name.charAt(0)}</span>
            )}
            <span className="min-w-0">
              <span className="block font-semibold">
                {b.name}
                {busy === b.rdns && connecting}
              </span>
              <span className="block text-[13px] text-muted">Installed in this browser</span>
            </span>
          </button>
        ))}
        {w.walletConnect && (
          <button onClick={() => go("walletconnect")} disabled={!!busy} className={option}>
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sunken" aria-hidden>
              <svg viewBox="0 0 24 24" className="size-5 text-cobalt" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2M18 14h2M14 18h6M14 14v6" /></svg>
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">
                WalletConnect
                {busy === "walletconnect" && connecting}
              </span>
              <span className="block text-[13px] text-muted">Scan a QR code with a wallet app on your phone.</span>
            </span>
          </button>
        )}
        {!w.browserWallets.length && (
          <div className="rounded-[var(--radius-control)] bg-sunken p-3.5 text-[13px] text-muted">
            No EVM wallet extension found in this browser. {w.walletConnect ? "Use WalletConnect with a wallet app, or install" : "Install"} MetaMask, Rabby or Coinbase Wallet{w.walletConnect ? "." : ", or open this page in your wallet app's browser on mobile."}
          </div>
        )}
        <button onClick={() => go("burner")} disabled={!!busy} className={option}>
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sunken text-sm font-semibold text-muted">D</span>
          <span className="min-w-0">
            <span className="block font-semibold">
              Demo wallet
              {busy === "burner" && connecting}
            </span>
            <span className="block text-[13px] text-muted">A key created for you and kept in this browser only.</span>
          </span>
        </button>
      </div>
      {err && <Notice tone="red" className="mt-4">{err}</Notice>}
    </Modal>
  );
}

function WalletButton() {
  const w = useWallet();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [xOpen, setXOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);
  if (!w.ready) return <div className="h-9 w-32" />;
  if (!w.address)
    return (
      <>
        <Button size="sm" onClick={() => setOpen(true)}>
          Connect wallet
        </Button>
        <ConnectModal open={open} onClose={() => setOpen(false)} />
      </>
    );
  const x = w.me?.identities.find((i) => i.platform === "x_manual");
  return (
    <div ref={ref} className="relative flex items-center gap-2">
      {w.me && !x && (
        <span className="hidden sm:block">
          <Button size="sm" variant="secondary" onClick={() => setXOpen(true)}>
            Connect X
          </Button>
        </span>
      )}
      <ConnectXModal open={xOpen} onClose={() => setXOpen(false)} />
      <button onClick={() => setMenu((m) => !m)} className="flex h-9 items-center gap-2.5 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-sm hover:border-line-strong" aria-expanded={menu}>
        {w.me && <span className="hidden font-semibold sm:inline">{w.me.tierName}</span>}
        <span className="num text-muted">{shortAddr(w.address)}</span>
      </button>
      {menu && (
        <div className="absolute right-0 top-11 z-40 w-72 rounded-[var(--radius-panel)] border border-line bg-surface p-1.5 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.25)]">
          <div className="px-3 py-2.5">
            <div className="text-xs text-muted">{w.kind === "burner" ? "Demo wallet, stored in this browser" : (w.walletName ?? "Browser wallet")}</div>
            <div className="num mt-1 break-all text-[13px]">{w.address}</div>
          </div>
          <div className="my-1 border-t border-line" />
          {x ? (
            <div className="flex items-center justify-between px-3 py-2 text-sm">
              <span>
                <span className="text-muted">X</span> <b>@{x.handle}</b>
              </span>
              <span className="text-xs font-semibold text-teal">Connected</span>
            </div>
          ) : (
            <button
              onClick={() => {
                setMenu(false);
                setXOpen(true);
              }}
              className="w-full rounded px-3 py-2 text-left text-sm font-semibold text-cobalt hover:bg-sunken"
            >
              Connect X
            </button>
          )}
          <button
            onClick={() => {
              setMenu(false);
              w.disconnect();
            }}
            className="w-full rounded px-3 py-2 text-left text-sm hover:bg-sunken"
          >
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}

/** Shown only when the server runs with a development flag, so nobody mistakes test scores for real ones. */
function DevBanner() {
  const w = useWallet();
  if (w.configError)
    return (
      <div className="bg-red-soft text-red">
        <div className="mx-auto max-w-6xl px-4 py-2 text-sm sm:px-6">Cannot reach the RialFi server: {w.configError}</div>
      </div>
    );
  if (!w.config) return null;
  const parts: string[] = [];
  if (w.config.panelMode === "heuristic") parts.push("the AI judges are offline test heuristics");
  if (w.config.rloMode === "simulated") parts.push("$RLO is simulated in a ledger");
  if (w.config.demoMode) parts.push("post text is typed in by hand");
  if (!parts.length) return null;
  const sentence = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return (
    <div className="border-b border-amber/20 bg-amber-soft">
      <div className="mx-auto max-w-6xl px-4 py-1.5 text-xs text-amber sm:px-6">
        <b className="font-semibold">Development build:</b> {sentence}. Scores here are not real.
      </div>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <div className="flex min-h-dvh flex-col pb-20 md:pb-0">
      <DevBanner />
      <header className="border-b border-line bg-canvas">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-8 px-4 sm:px-6">
          <Link href="/" className="font-display text-[19px] font-bold tracking-tight">
            RialFi
          </Link>
          <nav aria-label="Main" className="hidden h-full items-stretch gap-6 md:flex">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active(n.href) ? "page" : undefined}
                className={cx("-mb-px flex items-center border-b-2 text-sm font-semibold transition-colors", active(n.href) ? "border-cobalt text-ink" : "border-transparent text-muted hover:text-ink")}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeSwitch />
            <WalletButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">{children}</main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface md:hidden">
        <div className="mx-auto grid max-w-md grid-cols-5">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={active(n.href) ? "page" : undefined} className={cx("flex flex-col items-center gap-1 pb-2.5 pt-2 text-[11px] font-semibold", active(n.href) ? "text-cobalt" : "text-muted")}>
              <Icon d={n.icon} />
              {n.label}
            </Link>
          ))}
        </div>
      </nav>
      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-6 text-xs leading-relaxed text-muted sm:px-6">
          RialFi does not pay per post. Following X&apos;s January 2026 developer policy, what you earn is reputation, a soulbound Passport and access that partners open to it.
        </div>
      </footer>
    </div>
  );
}
