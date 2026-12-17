"use client";

import { useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { api } from "@/lib/api";
import { useWallet } from "@/lib/wallet";
import { Button, Modal, Notice, cx, fieldCls } from "./ui";

/** The X mark, drawn from X's brand asset. */
export function XMark({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

/**
 * Connect X by signing in with X (OAuth 2.0 with PKCE). The browser leaves for X and comes back to the
 * page it started on with ?x=connected (or the reason it did not), which <XReturn> reads.
 */
export function ConnectX({ onLinked }: { onLinked: () => void }) {
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [demoHandle, setDemoHandle] = useState("");
  const on = !!w.config?.xSignIn;

  const start = async () => {
    setErr(null);
    setBusy(true);
    try {
      const r = await api<{ authorizeUrl: string }>("/v1/identities/x/start", { body: { returnTo: window.location.pathname } });
      window.location.assign(r.authorizeUrl);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  // Local demos only: links a username without X. Such an account is not authorized, so it never ranks.
  const linkDemo = async () => {
    setErr(null);
    setBusy(true);
    try {
      await api("/v1/identities/challenge", { body: { platform: "x_manual" } });
      const r = await api<{ onchainCalldata: Hex | null }>("/v1/identities/verify", { body: { platform: "x_manual", handle: demoHandle.trim().replace(/^@/, ""), demo: true } });
      if (r.onchainCalldata && w.config?.chain && w.config.rloMode === "onchain") {
        await w.sendTx(w.config.chain.IdentityRegistry as Address, r.onchainCalldata).catch(() => undefined);
      }
      setDemoHandle("");
      onLinked();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <Button onClick={start} loading={busy} disabled={!on} size="sm" className="gap-2">
        <XMark />
        Sign in with X
      </Button>
      {on ? (
        <p className="text-xs text-muted">
          X asks you to authorize RialFi. RialFi reads your username and picture once, then hands the access back: it cannot post for you or read your messages.
        </p>
      ) : (
        <Notice tone="amber">Sign in with X is not set up on this server yet.</Notice>
      )}
      {w.config?.demoIdentity && (
        <div className="space-y-2 rounded-[var(--radius-control)] border border-dashed border-amber/50 p-3">
          <div className="text-xs text-amber">Local demo: link a username without X. It will not count on the leaderboard.</div>
          <div className="flex gap-2">
            <input value={demoHandle} onChange={(e) => setDemoHandle(e.target.value)} placeholder="X username, without @" className={cx(fieldCls, "h-9 text-sm")} />
            <Button onClick={linkDemo} disabled={busy || !demoHandle.trim()} variant="secondary" size="sm" className="shrink-0">
              Link in demo
            </Button>
          </div>
        </div>
      )}
      {err && <Notice tone="red">{err}</Notice>}
    </div>
  );
}

export function ConnectXModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const w = useWallet();
  return (
    <Modal open={open} onClose={onClose} title="Connect X">
      <p className="mb-5 text-sm text-muted">The leaderboard lists creators who signed in with X, and RialFi scores posts from that account.</p>
      <ConnectX
        onLinked={() => {
          void w.refreshMe();
          onClose();
        }}
      />
    </Modal>
  );
}

const RETURN_TEXT: Record<string, { tone: "teal" | "amber" | "red"; text: string }> = {
  connected: { tone: "teal", text: "X is connected. Your scored posts count from the next leaderboard sync." },
  cancelled: { tone: "amber", text: "You cancelled on X, so nothing was connected." },
  taken: { tone: "red", text: "That X account is already connected to another wallet." },
  expired: { tone: "amber", text: "That sign-in had expired. Start again with Connect X." },
  failed: { tone: "red", text: "X did not finish the sign-in. Try again." },
  refused: { tone: "red", text: "X did not finish the sign-in. Try again." },
};

/** After X sends the browser back: says how it went once, refreshes the account and drops ?x= from the URL. */
export function XReturn() {
  const w = useWallet();
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    const u = new URL(window.location.href);
    const x = u.searchParams.get("x");
    if (!x || !RETURN_TEXT[x]) return;
    setStatus(x);
    u.searchParams.delete("x");
    window.history.replaceState(null, "", u.pathname + u.search + u.hash);
  }, []);
  useEffect(() => {
    if (status === "connected" && w.address) void w.refreshMe();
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
  const handle = status === "connected" ? w.me?.identities.find((i) => i.platform === "x_manual" && i.via_x)?.handle : null;
  return (
    <div role="status" className="fx-rise fixed inset-x-0 bottom-5 z-50 mx-auto flex w-[min(92vw,30rem)] items-start gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4 text-sm shadow-[0_16px_40px_-16px_rgb(0_0_0/0.35)]">
      <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", m.tone === "teal" ? "bg-teal" : m.tone === "amber" ? "bg-amber" : "bg-red")} />
      <p className="flex-1">
        {handle ? (
          <>
            Signed in as <b>@{handle}</b>. {m.text.replace("X is connected. ", "")}
          </>
        ) : (
          m.text
        )}
      </p>
      <button onClick={() => setStatus(null)} className="text-muted hover:text-ink" aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}
