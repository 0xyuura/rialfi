"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useWallet } from "@/lib/wallet";
import { Button, Card, Notice, PanelHead } from "./ui";

interface SignInSession {
  id: string;
  device: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

function ago(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 2) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

/**
 * The browsers where this wallet is signed in to RialFi, from the server's own session records. Ending one
 * takes effect at once: its cookie stops working on the next request.
 */
export function SignInSessions() {
  const w = useWallet();
  const [list, setList] = useState<SignInSession[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setList((await api<{ sessions: SignInSession[] }>("/v1/auth/sessions")).sessions);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const end = async (id: string) => {
    setBusy(id);
    setErr(null);
    try {
      await api(`/v1/auth/sessions/${id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const endAll = async () => {
    setBusy("all");
    setErr(null);
    try {
      await api("/v1/auth/sessions/revoke-all", { method: "POST" });
      w.disconnect();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <Card>
      <PanelHead title="Sign-in sessions" id="sessions">
        Each browser where this wallet is signed in to RialFi. A session ends after 12 hours, when you disconnect, or when you end it here. RialFi never asks for your recovery phrase or private key.
      </PanelHead>
      {list === null && !err ? (
        <p className="mt-4 text-sm text-muted">Loading…</p>
      ) : (
        list && (
          <ul className="mt-4 divide-y divide-line rounded-[var(--radius-control)] border border-line">
            {list.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <span className="truncate">{s.device ?? "Unknown browser"}</span>
                    {s.current && <span className="shrink-0 rounded-full bg-sunken px-2 py-0.5 text-[11px] font-medium text-muted">This browser</span>}
                  </span>
                  <span className="block truncate text-[13px] text-muted">
                    Signed in {ago(s.createdAt)}, active {ago(s.lastSeenAt)}
                  </span>
                </span>
                {!s.current && (
                  <Button size="sm" variant="secondary" loading={busy === s.id} disabled={!!busy} onClick={() => void end(s.id)}>
                    End
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )
      )}
      {err && (
        <Notice tone="red" className="mt-4">
          {err}
        </Notice>
      )}
      <div className="mt-4 flex justify-end">
        <Button size="sm" variant="danger" loading={busy === "all"} disabled={!!busy} onClick={() => void endAll()}>
          Sign out everywhere
        </Button>
      </div>
    </Card>
  );
}
