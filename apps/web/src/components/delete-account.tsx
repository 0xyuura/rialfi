"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { num, rlo } from "@/lib/format";
import { useWallet } from "@/lib/wallet";
import { Button, Card, Field, Modal, Notice, PanelHead, fieldCls } from "./ui";

interface Summary {
  address: string;
  xHandle: string | null;
  posts: number;
  points: number;
  rloMode: "onchain" | "balance";
  rloLostAtto: string;
}

const DONE_EVENT = "rialfi:account-deleted";
const WORD = "delete";

/**
 * Delete account. The server deletes only after the wallet signs a request that names this site, so the
 * dialog lists what goes in real figures, asks for the word, then for the signature.
 */
export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <PanelHead title="Delete account" id="delete">
        Removes your RialFi profile, posts, points and balance for good. Your wallet signs to confirm, which costs nothing.
      </PanelHead>
      <div className="mt-4 flex justify-end">
        <Button size="sm" variant="danger" onClick={() => setOpen(true)}>
          Delete account…
        </Button>
      </div>
      <DeleteDialog open={open} onClose={() => setOpen(false)} />
    </Card>
  );
}

function DeleteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const w = useWallet();
  const router = useRouter();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [typed, setTyped] = useState("");
  const [step, setStep] = useState<"idle" | "sign" | "delete">("idle");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTyped("");
    setErr(null);
    setStep("idle");
    api<Summary>("/v1/account/delete")
      .then(setSummary)
      .catch((e: Error) => setErr(e.message));
  }, [open]);

  const busy = step !== "idle";
  const ready = typed.trim().toLowerCase() === WORD && !!summary && !busy;

  const run = async () => {
    setErr(null);
    try {
      setStep("sign");
      const s = await api<{ nonce: string; message: string; domain: string }>("/v1/account/delete/start", { method: "POST" });
      // The request must be for this site; anything else is refused before the wallet sees it.
      if (s.domain !== window.location.host || !s.message.startsWith(`${window.location.host} asks you to delete your RialFi account.`))
        throw new Error("This delete request is not for this site. Nothing was signed.");
      const signature = await w.signMessage(s.message);
      setStep("delete");
      await api("/v1/account/delete", { body: { nonce: s.nonce, signature } });
      w.disconnect();
      router.replace("/");
      window.dispatchEvent(new CustomEvent(DONE_EVENT, { detail: summary?.xHandle ?? "" }));
    } catch (e) {
      const m = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message;
      setErr(/reject|denied|cancel/i.test(m) ? "The signature was declined in your wallet. Nothing was deleted." : m);
      setStep("idle");
    }
  };

  const lost = BigInt(summary?.rloLostAtto ?? "0");
  return (
    <Modal open={open} onClose={busy ? () => undefined : onClose} title="Delete your account?">
      <p className="text-[15px] text-muted">This cannot be undone. RialFi removes:</p>
      {summary ? (
        <ul className="mt-3 divide-y divide-line rounded-[var(--radius-control)] border border-line text-[15px] [&>li]:px-4 [&>li]:py-2.5">
          <li>Your profile{summary.xHandle ? <> and the X account <span className="font-medium">@{summary.xHandle}</span> linked to it</> : null}</li>
          <li>
            {summary.posts === 0 ? "Your submissions (none so far)" : <>{num(summary.posts)} {summary.posts === 1 ? "submission" : "submissions"} and {num(summary.points, 1)} points, so you leave the leaderboard</>}
          </li>
          {summary.rloMode === "balance" ? (
            <li>Your in-app balance of {rlo(lost)}</li>
          ) : (
            lost > 0n && <li>{rlo(lost)} in rewards that have not been sent to your wallet yet</li>
          )}
          <li>Check-ins, streaks, wallet reputation and sign-in sessions on every browser</li>
        </ul>
      ) : (
        !err && <p className="mt-3 text-sm text-muted">Loading what your account holds…</p>
      )}
      <p className="mt-4 text-sm text-muted">
        {summary?.rloMode === "onchain" ? "$RLO already in your wallet stays there, along with anything recorded on chain. " : ""}
        {summary?.xHandle ? `@${summary.xHandle} cannot collect the welcome $RLO again, and another wallet can link it only after 30 days. ` : ""}
        This wallet can sign up again at any time{summary?.xHandle ? ", without a second welcome grant" : ""}.
      </p>

      <div className="mt-5">
        <Field label={`Type ${WORD} to confirm`}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={busy} className={`${fieldCls} h-11`} />
        </Field>
      </div>
      {err && (
        <Notice tone="red" className="mt-4">
          {err}
        </Notice>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Keep account
        </Button>
        <Button variant="danger" loading={busy} disabled={!ready} onClick={() => void run()}>
          {step === "sign" ? "Sign in your wallet…" : step === "delete" ? "Deleting…" : "Sign and delete"}
        </Button>
      </div>
    </Modal>
  );
}

/** Shown on the home page RialFi lands on right after the deletion. */
export function AccountDeletedNotice() {
  const [handle, setHandle] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setHandle((e as CustomEvent<string>).detail);
    window.addEventListener(DONE_EVENT, on);
    return () => window.removeEventListener(DONE_EVENT, on);
  }, []);
  return (
    <Modal open={handle !== null} onClose={() => setHandle(null)} title="Account deleted">
      <p className="text-[15px] text-muted">
        Your RialFi account is gone, and every browser where it was signed in is signed out.
        {handle ? ` @${handle} is no longer linked to RialFi.` : ""}
      </p>
      <div className="mt-5 flex justify-end">
        <Button onClick={() => setHandle(null)}>Done</Button>
      </div>
    </Modal>
  );
}
