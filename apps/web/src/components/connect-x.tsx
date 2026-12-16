"use client";

import { useState } from "react";
import type { Address, Hex } from "viem";
import { api } from "@/lib/api";
import { useWallet } from "@/lib/wallet";
import { Button, Modal, Notice, cx, fieldCls } from "./ui";

/** Reads the handle from an X post link (x.com or twitter.com /<handle>/status/<id>). */
export function handleFromXLink(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (!/(^|\.)(x|twitter)\.com$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/\d+/);
    return m ? m[1]! : null;
  } catch {
    return null;
  }
}

/**
 * Link an X account without X login or API: RialFi gives a one-time code, the creator posts it from their
 * account (the button opens X with the text filled in), then pastes the post link. The handle comes from the link.
 */
export function ConnectX({ onLinked }: { onLinked: () => void }) {
  const w = useWallet();
  const [ch, setCh] = useState<{ challengeCode: string; expiresAt: string } | null>(null);
  const [proofUrl, setProofUrl] = useState("");
  const [demoHandle, setDemoHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const demo = !!w.config?.demoMode;
  const handle = handleFromXLink(proofUrl);
  const postText = ch ? `Linking my X account to RialFi, the reputation layer for @RialoHQ creators. Code: ${ch.challengeCode}` : "";

  const start = async () => {
    setErr(null);
    setBusy(true);
    try {
      setCh(await api("/v1/identities/challenge", { body: { platform: "x_manual" } }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const verify = async (asDemo: boolean) => {
    setErr(null);
    const h = asDemo ? demoHandle.trim().replace(/^@/, "") : handle;
    if (!h) return setErr("Paste the link to your post, like x.com/yourname/status/123…");
    setBusy(true);
    try {
      const r = await api<{ onchainCalldata: Hex | null }>("/v1/identities/verify", { body: { platform: "x_manual", handle: h, proofUrl: asDemo ? undefined : proofUrl.trim(), demo: asDemo } });
      if (r.onchainCalldata && w.config?.chain && w.config.rloMode === "onchain") {
        await w.sendTx(w.config.chain.IdentityRegistry as Address, r.onchainCalldata).catch(() => undefined); // optional on-chain anchor
      }
      setCh(null);
      setProofUrl("");
      setDemoHandle("");
      onLinked();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!ch)
    return (
      <div className="space-y-3">
        <Button onClick={start} loading={busy} size="sm">
          Get a verification code
        </Button>
        <p className="text-xs text-muted">No X login and no app permissions. You post a short code from your account, and that post proves it is yours.</p>
        {err && <Notice tone="red">{err}</Notice>}
      </div>
    );

  return (
    <div className="space-y-4">
      <ol className="space-y-4 text-sm">
        <li>
          <div className="font-semibold">1. Post the code on X</div>
          <div className="mt-2 rounded-[var(--radius-control)] bg-sunken p-3.5">
            <div className="text-xs text-muted">Your code, valid for 30 minutes</div>
            <div className="num mt-1 select-all text-lg tracking-wide">{ch.challengeCode}</div>
          </div>
          <a
            href={`https://x.com/intent/post?text=${encodeURIComponent(postText)}`}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex h-9 items-center rounded-[var(--radius-control)] border border-line-strong px-3 text-[13px] font-semibold hover:border-ink"
          >
            Open X with the post written ↗
          </a>
        </li>
        <li>
          <div className="font-semibold">2. Paste the link to that post</div>
          <input value={proofUrl} onChange={(e) => setProofUrl(e.target.value)} inputMode="url" placeholder="Link to the X post with the code" aria-label="Link to the X post with the code" className={cx(fieldCls, "mt-2 h-10 text-sm")} />
          <div className="mt-1.5 text-xs text-muted">{handle ? <>Linking <b className="text-ink">@{handle}</b></> : "The account is read from the link."}</div>
        </li>
      </ol>
      <Button onClick={() => verify(false)} loading={busy} disabled={!handle} size="sm">
        Verify and connect
      </Button>
      {demo && (
        <div className="space-y-2 rounded-[var(--radius-control)] border border-dashed border-amber/50 p-3">
          <div className="text-xs text-amber">Demo mode: skip posting and link any username.</div>
          <div className="flex gap-2">
            <input value={demoHandle} onChange={(e) => setDemoHandle(e.target.value)} placeholder="X username, without @" className={cx(fieldCls, "h-9 text-sm")} />
            <Button onClick={() => verify(true)} disabled={busy || !demoHandle.trim()} variant="secondary" size="sm" className="shrink-0">
              Verify in demo mode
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
      <p className="mb-5 text-sm text-muted">RialFi scores posts from X only, so it needs to know which account is yours.</p>
      <ConnectX
        onLinked={() => {
          void w.refreshMe();
          onClose();
        }}
      />
    </Modal>
  );
}
