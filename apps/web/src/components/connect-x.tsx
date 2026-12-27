"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useWallet } from "@/lib/wallet";
import { dateFull } from "@/lib/format";
import { Button, Modal, Notice, cx } from "./ui";

/** The X mark, drawn from X's brand asset. */
export function XMark({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

/**
 * Starts Sign in with X: the browser leaves for X and comes back to this page with ?x=<outcome>.
 * From a /u/<handle> page it comes back to /profile, as the handle may change with the account.
 */
export async function startXSignIn() {
  const here = window.location.pathname;
  const r = await api<{ authorizeUrl: string }>("/v1/identities/x/start", { body: { returnTo: here.startsWith("/u/") ? "/profile" : here } });
  window.location.assign(r.authorizeUrl);
}

/**
 * Connect X by signing in with X (OAuth 2.0 with PKCE). The browser leaves for X and comes back to the
 * page it started on with ?x=connected (or the reason it did not), which <XReturn> reads.
 */
export function ConnectX({ label = "Sign in with X", hint = true }: { label?: string; hint?: boolean }) {
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const on = !!w.config?.xSignIn;

  const start = async () => {
    setErr(null);
    setBusy(true);
    try {
      await startXSignIn();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <Button onClick={start} loading={busy} disabled={!on} size="sm" className="gap-2">
        <XMark />
        {label}
      </Button>
      {!on ? (
        <Notice tone="amber">Sign in with X is not set up on this server yet.</Notice>
      ) : (
        hint && <p className="text-xs text-muted">X asks you to authorize RialFi. RialFi reads your name, username, picture, banner and bio once for your profile, then hands the access back: it cannot post for you or read your messages.</p>
      )}
      {err && <Notice tone="red">{err}</Notice>}
    </div>
  );
}

export function ConnectXModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Connect X">
      <p className="mb-5 text-sm text-muted">The leaderboard lists creators who signed in with X, and RialFi scores posts from that account.</p>
      <ConnectX />
    </Modal>
  );
}

/**
 * Switch to another X account. X signs in whoever is logged in on x.com and has no "pick an account" screen
 * for apps, so the switch starts on x.com.
 */
export function SwitchXModal({ open, onClose, handle }: { open: boolean; onClose: () => void; handle: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setErr(null);
    setBusy(true);
    try {
      await startXSignIn();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Switch X account">
      <ol className="space-y-3 text-sm">
        <li className="flex gap-3">
          <span className="code grid size-6 shrink-0 place-items-center rounded-full bg-sunken text-xs">1</span>
          <span>
            X signs in the account that is open on x.com, now <b>@{handle}</b>. Open x.com and switch to the other account (or log out) in this browser.
          </span>
        </li>
        <li className="flex gap-3">
          <span className="code grid size-6 shrink-0 place-items-center rounded-full bg-sunken text-xs">2</span>
          <span>Come back and continue. The new account replaces @{handle} on this wallet.</span>
        </li>
      </ol>
      <div className="mt-6 flex flex-wrap gap-2">
        <a href="https://x.com" target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] px-3 text-[13px] font-medium ring-1 ring-inset ring-line-strong hover:ring-ink/40">
          <XMark /> Open x.com
        </a>
        <Button size="sm" onClick={go} loading={busy}>
          Continue with X
        </Button>
      </div>
      {err && <Notice tone="red" className="mt-4">{err}</Notice>}
    </Modal>
  );
}

/** Disconnect X: the account leaves this wallet and the leaderboard (at the next sync); its scored posts stay on record. */
export function DisconnectXModal({ open, onClose, handle }: { open: boolean; onClose: () => void; handle: string }) {
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setErr(null);
    setBusy(true);
    try {
      await api("/v1/identities/x", { method: "DELETE" });
      await w.refreshMe();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={`Disconnect @${handle}?`}>
      <ul className="list-disc space-y-2 pl-5 text-sm text-muted">
        <li>Your scored posts and points stay on record.</li>
        <li>You leave the leaderboard at the next sync, and new posts are not scored until you sign in with X again.</li>
        <li>You can sign in with @{handle} again here at any time. Moving it to another wallet is allowed once every 30 days.</li>
      </ul>
      <div className="mt-6 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>
          Keep it
        </Button>
        <Button size="sm" variant="danger" onClick={go} loading={busy}>
          Disconnect X
        </Button>
      </div>
      {err && <Notice tone="red" className="mt-4">{err}</Notice>}
    </Modal>
  );
}

const RETURN_TEXT: Record<string, { tone: "teal" | "amber" | "red"; text: string }> = {
  connected: { tone: "teal", text: "X is connected. Your scored posts count from the next leaderboard sync." },
  same: { tone: "amber", text: "X sent back the same account. To use another one, switch accounts on x.com first, then try again." },
  cancelled: { tone: "amber", text: "You cancelled on X, so nothing was connected." },
  taken: { tone: "red", text: "That X account is already connected to another wallet. Disconnect it there first." },
  cooldown: { tone: "amber", text: "That X account changed wallets in the last 30 days. An X account can move to another wallet once every 30 days." },
  expired: { tone: "amber", text: "That sign-in had expired. Start again with Connect X." },
  signedin: { tone: "teal", text: "Signed in with X. You can share contributions now. On-chain actions require your wallet." },
  unlinked: { tone: "amber", text: "That X account is not linked to a RialFi wallet yet. Connect your wallet once, then sign in with X from your profile. After that, Continue with X signs you straight in." },
  failed: { tone: "red", text: "X did not finish the sign-in. Try again." },
  refused: { tone: "red", text: "X did not finish the sign-in. Try again." },
};

/** After X sends the browser back: says how it went once, refreshes the account and drops ?x= from the URL. */
export function XReturn() {
  const w = useWallet();
  const [status, setStatus] = useState<string | null>(null);
  const [until, setUntil] = useState<string | null>(null);
  const [welcome, setWelcome] = useState<string | null>(null);
  useEffect(() => {
    const u = new URL(window.location.href);
    const x = u.searchParams.get("x");
    if (!x || !RETURN_TEXT[x]) return;
    setStatus(x);
    const t = u.searchParams.get("until");
    setUntil(t && !Number.isNaN(Date.parse(t)) ? t : null);
    const wg = u.searchParams.get("welcome");
    setWelcome(wg && /^\d{1,6}$/.test(wg) ? wg : null);
    u.searchParams.delete("x");
    u.searchParams.delete("until");
    u.searchParams.delete("welcome");
    window.history.replaceState(null, "", u.pathname + u.search + u.hash);
  }, []);
  useEffect(() => {
    if ((status === "connected" || status === "same" || status === "signedin") && w.address) void w.refreshMe();
    // refresh once the session is back after the page load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, w.address]);
  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(null), 9000);
    return () => clearTimeout(t);
  }, [status]);
  if (!status) return null;
  const m = RETURN_TEXT[status]!;
  const handle = status === "connected" || status === "same" || status === "signedin" ? w.me?.identities.find((i) => i.platform === "x_manual" && i.via_x)?.handle : null;
  return (
    <div role="status" className="fx-rise fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[45] lg:bottom-5 mx-auto flex w-[min(92vw,30rem)] items-start gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4 text-sm shadow-[0_16px_40px_-16px_rgb(0_0_0/0.35)]">
      <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", m.tone === "teal" ? "bg-teal" : m.tone === "amber" ? "bg-amber" : "bg-red")} />
      <p className="flex-1">
        {status === "cooldown" && until ? (
          <>
            That X account changed wallets in the last 30 days. It can move to this wallet on <b>{dateFull(until)}</b>.
          </>
        ) : handle && status === "same" ? (
          <>
            X sent back <b>@{handle}</b> again. To use another account, switch accounts on x.com first, then try again.
          </>
        ) : handle && status === "signedin" ? (
          <>
            Signed in with X as <b>@{handle}</b>.
          </>
        ) : handle ? (
          <>
            Signed in as <b>@{handle}</b>. {m.text.replace("X is connected. ", "")}
            {welcome && status === "connected" && (
              <>
                {" "}
                Welcome: <b className="num">+{welcome} $RLO</b> {w.config?.rloMode === "onchain" ? "is on its way to your wallet" : "is in your balance"}.
              </>
            )}
          </>
        ) : (
          m.text
        )}
      </p>
      <button onClick={() => setStatus(null)} className="-m-2.5 grid size-10 shrink-0 place-items-center text-muted hover:text-ink" aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}
