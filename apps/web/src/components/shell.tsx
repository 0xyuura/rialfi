"use client";

import { RialoGlyph } from "./rialo-mark";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useWallet } from "@/lib/wallet";
import { dateFull, rlo, shortAddr } from "@/lib/format";
import { mediaSrc } from "@/lib/api";
import { Button, Modal, Notice, cx } from "./ui";
import { Avatar, TierChip } from "./fx";
import { ConnectXModal, XMark, XReturn } from "./connect-x";
import { CreatorSearch } from "./creator-search";
import { AccountDeletedNotice } from "./delete-account";
import { Mark } from "./mark";
import { WALLET_DIALOG_EVENT, openWalletDialog, type WalletDialogMode } from "@/lib/dialogs";

/** Discovery pages share a second navigation inside Explore. */
const NAV = [
  { href: "/", label: "Home", icon: "M4 10.5 12 4l8 6.5V20H14.5v-5.5h-5V20H4z" },
  { href: "/explore", label: "Explore", icon: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20 M16 8l-2.5 5.5L8 16l2.5-5.5z" },
  { href: "/campaigns", label: "Campaigns", icon: "M4 5.5h16M4 12h16M4 18.5h10" },
  { href: "/leaderboard", label: "Leaderboard", icon: "M5 20v-6M12 20V5M19 20v-10" },
  { href: "/rewards", label: "Rewards", icon: "M4 9h16v4H4zM5.5 13v7h13v-7M12 9v11M12 9c-1.5-.2-4.5-1-4.5-3a1.8 1.8 0 0 1 3.2-1.1L12 9l1.3-4.1A1.8 1.8 0 0 1 16.5 6c0 2-3 2.8-4.5 3z" },
  { href: "/profile", label: "Profile", icon: "M12 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM5 20a7 7 0 0 1 14 0" },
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
    <div role="radiogroup" aria-label="Theme" className="flex items-center rounded-[var(--radius-control)] p-0.5 ring-1 ring-inset ring-line">
      {THEMES.map((t) => (
        <button
          key={t.id}
          role="radio"
          aria-checked={theme === t.id}
          aria-label={t.label}
          title={t.label}
          onClick={() => choose(t.id)}
          className={cx("grid size-7 place-items-center rounded-[4px] transition-colors duration-[120ms]", theme === t.id ? "bg-sunken text-ink" : "text-faint hover:text-ink")}
        >
          <Icon d={t.icon} className="size-4" />
        </button>
      ))}
    </div>
  );
}

export function ConnectModal({ open, onClose, switchFrom }: { open: boolean; onClose: () => void; switchFrom?: string | null }) {
  const w = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const go = async (kind: "injected" | "walletconnect", rdns?: string) => {
    setBusy(rdns ?? kind);
    setErr(null);
    try {
      await w.connect(kind, rdns, { pick: !!switchFrom });
      onClose();
    } catch (e) {
      const m = (e as Error).message.split("\n")[0] ?? "Could not connect";
      setErr(/reject|denied|cancel|reset|closed/i.test(m) ? "The request was cancelled in the wallet." : m);
    } finally {
      setBusy(null);
    }
  };
  const withX = async () => {
    setBusy("x");
    setErr(null);
    try {
      await w.signInWithX();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  };
  const option = "flex w-full items-center gap-3 rounded-[var(--radius-control)] border border-line p-3.5 text-left transition-[border-color,background-color] hover:border-ink/50 hover:bg-sunken/60 disabled:pointer-events-none disabled:opacity-50";
  const connecting = <span className="font-normal text-muted"> connecting…</span>;
  return (
    <Modal open={open} onClose={onClose} title={switchFrom ? "Switch wallet" : w.xHandle ? "Link a wallet" : "Sign up or sign in"}>
      {switchFrom ? (
        <div className="space-y-2 text-sm text-muted">
          <p>
            Pick the wallet, then the account in it. Each wallet is its own RialFi account: your X account, points and tier stay with <span className="code text-ink">{shortAddr(switchFrom)}</span>. One signature, no transaction.
          </p>
          <p>
            To bring your X account along, disconnect it here first, then sign in with X on the new wallet. An X account can move to another wallet once every {w.me?.walletMove?.cooldownDays ?? 30} days
            {w.me?.walletMove?.nextMoveAt ? (
              <>
                : yours can move again on <b className="text-ink">{dateFull(w.me.walletMove.nextMoveAt)}</b>.
              </>
            ) : (
              "."
            )}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted">{w.xHandle ? `One signature links this wallet to @${w.xHandle}. You can then sign in with either account.` : "Start with X or choose your EVM wallet. Signing in is free."}</p>
      )}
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
              <svg viewBox="0 0 24 24" className="size-5 text-ink" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2M18 14h2M14 18h6M14 14v6" /></svg>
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
      </div>
      {!switchFrom && !w.xHandle && w.config?.xSignIn && (
        <>
          <div className="my-4 flex items-center gap-3 text-xs text-faint" aria-hidden>
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
          <button onClick={withX} disabled={!!busy} className={option}>
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-ink text-canvas" aria-hidden>
              <XMark className="size-3.5" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">
                Continue with X
                {busy === "x" && connecting}
              </span>
              <span className="block text-[13px] text-muted">Create your account or sign in. Add a wallet later for on-chain actions.</span>
            </span>
          </button>
        </>
      )}
      {err && <Notice tone="red" className="mt-4">{err}</Notice>}
    </Modal>
  );
}

/** The wallet dialog every page opens through openWalletDialog(). It lives in the shell, so a switch that signs the old wallet out midway keeps it open. */
function WalletDialog() {
  const w = useWallet();
  const [mode, setMode] = useState<{ switchFrom: string | null } | null>(null);
  const addr = useRef(w.address);
  addr.current = w.address;
  useEffect(() => {
    const on = (e: Event) => setMode({ switchFrom: (e as CustomEvent<WalletDialogMode>).detail === "switch" ? addr.current : null });
    window.addEventListener(WALLET_DIALOG_EVENT, on);
    return () => window.removeEventListener(WALLET_DIALOG_EVENT, on);
  }, []);
  return <ConnectModal open={!!mode} switchFrom={mode?.switchFrom} onClose={() => setMode(null)} />;
}

function WalletButton() {
  const w = useWallet();
  const [menu, setMenu] = useState(false);
  const [xOpen, setXOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector('[aria-modal="true"]') && setMenu(false);
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);
  if (!w.ready) return <div className="h-9 w-32" />;
  if(w.xHandle)return <Link href="/profile" className="max-w-28 truncate rounded-full bg-action px-3 py-2 text-xs text-action-ink">@{w.xHandle}</Link>;
  if (!w.address)
    return (
      <>
        <Button size="sm" onClick={() => openWalletDialog()} aria-label="Sign up or sign in">
          <span>
            <span className="min-[500px]:hidden">Join</span><span className="max-[499px]:hidden">Sign in / Sign up</span>
          </span>
        </Button>
      </>
    );
  // Only an account signed in with X counts as connected; an older link without X sign-in still offers Connect X.
  const x = w.me?.identities.find((i) => i.platform === "x_manual" && i.via_x);
  return (
    <div ref={ref} className="relative flex items-center gap-2">
      {w.me && !x && (
        <button
          onClick={() => setXOpen(true)}
          aria-label="Connect X"
          title="Connect X"
          className="hidden size-9 place-items-center rounded-[var(--radius-control)] bg-surface text-ink ring-1 ring-inset ring-line-strong transition-colors duration-[120ms] hover:ring-ink/40 sm:grid"
        >
          <XMark className="size-3.5" />
        </button>
      )}
      <ConnectXModal open={xOpen} onClose={() => setXOpen(false)} />
      <button onClick={() => setMenu((m) => !m)} className="flex h-9 items-center gap-2 rounded-[var(--radius-control)] bg-surface pl-1 pr-1 text-sm sm:pr-2.5 lg:pr-1 xl:pr-2.5 ring-1 ring-inset ring-line transition-colors duration-[120ms] hover:ring-line-strong" aria-expanded={menu} aria-label="Account menu">
        <Avatar seed={w.address} label={x?.handle ?? w.me?.displayName ?? "R"} src={mediaSrc(w.me?.avatarUrl)} size={28} />
        <span className="code hidden whitespace-nowrap text-[13px] text-muted sm:inline lg:hidden xl:inline">{shortAddr(w.address)}</span>
      </button>
      {menu && (
        <div className="fx-rise absolute right-0 top-11 z-40 w-72 rounded-[var(--radius-panel)] border border-line bg-surface p-1.5 shadow-[0_16px_40px_-16px_rgb(0_0_0/0.35)]">
          <div className="px-3 py-2.5">
            {w.me && <TierChip tier={w.me.tier} name={w.me.tierName} className="mb-2" />}
            <div className="text-xs text-muted">{w.walletName ?? "Browser wallet"}</div>
            <div className="code mt-1 break-all text-[13px]">{w.address}</div>
          </div>
          <div className="my-1 border-t border-line" />
          <Link href="/profile" onClick={() => setMenu(false)} className="block rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium hover:bg-sunken">
            Your profile
          </Link>
          <Link href="/flex" onClick={() => setMenu(false)} className="block rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium hover:bg-sunken">
            Flex card
          </Link>
          {w.me?.rlo.balanceAtto != null && (
            <Link href="/rewards#rlo" onClick={() => setMenu(false)} className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium hover:bg-sunken">
              <span>$RLO balance</span>
              <span className="num text-[13px]">{rlo(w.me.rlo.balanceAtto)}</span>
            </Link>
          )}
          <div className="my-1 border-t border-line" />
          {x ? (
            <Link href="/profile#accounts" onClick={() => setMenu(false)} className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] px-3 py-2 text-sm hover:bg-sunken">
              <span className="flex min-w-0 items-center gap-2">
                <XMark className="size-3.5 shrink-0" />
                <b className="truncate">@{x.handle}</b>
              </span>
              <span className="shrink-0 text-xs text-muted">Switch or disconnect</span>
            </Link>
          ) : (
            <button
              onClick={() => {
                setMenu(false);
                setXOpen(true);
              }}
              className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-3 py-2 text-left text-sm font-medium hover:bg-sunken"
            >
              <XMark className="size-3.5" />
              Sign in with X
            </button>
          )}
          <button
            onClick={() => {
              setMenu(false);
              openWalletDialog("switch");
            }}
            className="w-full rounded-[var(--radius-control)] px-3 py-2 text-left text-sm hover:bg-sunken"
          >
            Switch wallet
          </button>
          <button
            onClick={() => {
              setMenu(false);
              w.disconnect();
            }}
            className="w-full rounded-[var(--radius-control)] px-3 py-2 text-left text-sm text-red hover:bg-sunken"
          >
            Disconnect wallet
          </button>
        </div>
      )}
    </div>
  );
}

/** Shown only when the web app cannot reach the API, so a blank page is never left unexplained. */
function ServerError() {
  const w = useWallet();
  if (!w.configError) return w.config && w.config.panelMode!=="live" ? <div role="status" className="bg-sunken p-2 text-center text-xs">{w.config.panelMode==="heuristic"?"Practice mode. Scores use local rules and stay out of Explore.":"AI scoring is paused. Browsing and project contributions are open."}</div> : null;
  return (
    <div className="bg-red-soft text-red">
      <div className="mx-auto max-w-6xl px-4 py-2 text-sm sm:px-6">Cannot reach the RialFi server: {w.configError}</div>
    </div>
  );
}

/** The RialFi mark: two people joined head to head, inside the tile that holds them. Yours is ink, the other is teal. */

const FOOT = [
  { title: "Create", links: [["Explore", "/explore"],["Mindshare", "/mindshare"],["Contribute", "/contribute"],["Campaigns", "/campaigns"], ["Leaderboard", "/leaderboard"]] },
  { title: "You", links: [["Sign up", "/signup"],["Your profile", "/profile"], ["Rewards", "/rewards"]] },
  {
    title: "Rialo",
    links: [
      ["Website", "https://www.rialo.io"],
      ["Docs", "https://www.rialo.io/docs"],
      ["X", "https://x.com/RialoHQ"],
      ["Blog", "https://www.rialo.io/blog"],
      ["Reddit", "https://www.reddit.com/r/Rialo"],
    ],
  },
] as const;

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href) || (href==="/explore" && ["/mindshare","/contribute"].includes(path)));
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip pb-20 lg:pb-0">
      <ServerError />
      <header className="sticky top-0 z-40 border-b border-line bg-canvas">
        <div className="mx-auto grid h-14 max-w-6xl grid-cols-[1fr_auto] items-center gap-4 px-4 sm:px-6 lg:grid-cols-[auto_1fr_auto]">
          <Link href="/" className="flex w-fit items-center gap-2 text-[17px] font-semibold tracking-[-0.03em]">
            <Mark />
            <span className="max-[359px]:sr-only">RialFi</span>
          </Link>
          <nav aria-label="Main" className="hidden h-14 items-stretch justify-center gap-4 xl:gap-6 lg:flex">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active(n.href) ? "page" : undefined}
                className={cx("-mb-px flex items-center border-b-2 text-sm font-medium transition-colors duration-[120ms]", active(n.href) ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink")}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center justify-end gap-1.5 min-[360px]:gap-2">
            <CreatorSearch />
            <ThemeSwitch />
            <WalletButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">{children}</main>
      <XReturn />
      <AccountDeletedNotice />
      <WalletDialog />
      <nav aria-label="Main" data-tabbar className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas pb-[env(safe-area-inset-bottom)] lg:hidden">
        <div className="mx-auto grid max-w-xl grid-cols-6">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active(n.href) ? "page" : undefined}
              className={cx("relative flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-medium transition-colors", active(n.href) ? "text-ink" : "text-faint")}
            >
              {active(n.href) && <span aria-hidden className="absolute inset-x-5 top-0 h-0.5 bg-ink" />}
              <Icon d={n.icon} />
              {n.href==="/leaderboard" ? "Ranks" : n.href==="/campaigns" ? "Briefs" : n.label}
            </Link>
          ))}
        </div>
      </nav>
      <footer className="border-t border-line">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 sm:grid-cols-3 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          <div className="sm:col-span-3 md:col-span-1">
            <span className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.03em]">
              <Mark />
              RialFi
            </span>
            <p className="mt-3 max-w-md text-[13px] leading-relaxed text-muted">
              Write about Rialo on X, get a score with the reasons behind it, and turn your rank into partner access. RialFi does not pay per post: following X&apos;s January 2026 developer policy, what you earn is reputation and a soulbound Passport.
            </p>
          </div>
          {FOOT.map((c) => (
            <div key={c.title}>
              <div className="label flex items-center gap-1.5">
                {c.title === "Rialo" && <RialoGlyph className="h-3 w-auto text-ink" />}
                {c.title}
              </div>
              <ul className="mt-3 space-y-2 text-sm">
                {c.links.map(([label, href]) => (
                  <li key={href}>
                    {href.startsWith("https://") ? (
                      <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-muted transition-colors hover:text-ink">
                        {label}
                        <svg viewBox="0 0 12 12" aria-hidden className="size-2.5 opacity-60" fill="none" stroke="currentColor" strokeWidth={1.5}><path d="M4 2.5h5.5V8M9.5 2.5 2.5 9.5" /></svg>
                        <span className="sr-only"> (Rialo, opens in a new tab)</span>
                      </a>
                    ) : (
                      <Link href={href} className="text-muted transition-colors hover:text-ink">
                        {label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </footer>
    </div>
  );
}
