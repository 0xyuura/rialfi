"use client";
import { useState, type FormEvent } from "react";
import { Discovery, ResponseState } from "@/components/discovery";
import { Button, ButtonLink, Card, Field, Notice, fieldCls } from "@/components/ui";
import { api } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useWallet } from "@/lib/wallet";
import { openWalletDialog } from "@/lib/dialogs";
import { startXSignIn } from "@/components/connect-x";

type Proof = {
  id: string;
  title: string;
  kind: string;
  evidence: string;
  status: "pending" | "approved" | "rejected";
  review_note: string | null;
  created_at: string;
};
const kinds = ["Code", "Demo", "Tutorial", "Research", "Translation", "Community"];
export default function Contribute() {
  const w = useWallet();
  const handle = w.xHandle ?? w.me?.identities.find((x) => x.platform === "x_manual" && x.via_x)?.handle;
  const [error, setError] = useState("");
  return (
    <Discovery
      title="Proof of contribution"
      subtitle="Share what you built or taught about Rialo. A reviewer checks the evidence before your work appears in Explore."
    >
      {w.ready &&
        (handle ? (
          <Submission key={handle} handle={handle} />
        ) : (
          <Card>
            <h2 className="text-xl font-semibold">{w.address ? "Verify your X account" : "Sign in to share your work"}</h2>
            <p className="my-4 text-muted">
              We use your X identity to credit you. Project reviews are free and require no wallet signature.
            </p>
            {w.address ? (
              <Button onClick={() => startXSignIn().catch((e) => setError(e.message))}>Connect X</Button>
            ) : (
              <Button onClick={() => openWalletDialog()}>Sign up or sign in</Button>
            )}
            {error && <Notice tone="red">{error}</Notice>}
          </Card>
        ))}
    </Discovery>
  );
}

function Submission({ handle }: { handle: string }) {
  const state = useApi<Proof[]>("/v1/contributions/mine");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [sent, setSent] = useState(false);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    setSent(false);
    try {
      await api("/v1/contributions", { body: Object.fromEntries(new FormData(form)) });
      form.reset();
      setSent(true);
      await state.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.25fr_1fr]">
      <Card>
        <h2 className="text-xl font-semibold">New submission</h2>
        <p className="mt-1 text-sm text-muted">Submitting as @{handle}</p>
        <form className="mt-6 space-y-5" onSubmit={send}>
          <Field label="Contribution type">
            <select className={fieldCls + " h-11"} name="kind">
              {kinds.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </Field>
          <Field label="Title">
            <input
              className={fieldCls + " h-11"}
              name="title"
              required
              minLength={5}
              maxLength={100}
              placeholder="A working demo of Rialo web calls"
            />
          </Field>
          <Field label="Public evidence" hint="For code, link a public GitHub, GitLab or Codeberg repository, commit or pull request.">
            <input type="url" name="evidence" required maxLength={1000} className={fieldCls + " h-11"} placeholder="https://" />
          </Field>
          <Field label="What did you contribute?" hint="30 to 800 characters. Include a way to verify authorship.">
            <textarea
              name="description"
              required
              minLength={30}
              maxLength={800}
              rows={5}
              className={fieldCls + " py-3"}
              placeholder="Describe your part in the work and how it helps the Rialo community."
            />
          </Field>
          <p className="text-xs leading-relaxed text-muted">
            Approved entries publish your handle, title, explanation and link. We compare descriptions and evidence links across accounts. Credit collaborators and explain your part. No points are awarded
            automatically.
          </p>
          {error && <Notice tone="red">{error}</Notice>}
          {sent && <Notice tone="teal">Submitted for review. Track the decision in your history.</Notice>}
          <Button loading={busy} variant="teal" type="submit">
            Send for review
          </Button>
        </form>
      </Card>
      <aside className="space-y-4">
        <Card>
          <h2 className="mb-3 text-xl font-semibold">Your history</h2>
          <ResponseState {...state} />
          {state.data?.length === 0 && <p className="text-sm text-muted">Your submitted work and reviewer feedback will appear here.</p>}
          {state.data?.map((p) => (
            <article className="my-3 border-t border-line pt-4 text-sm" key={p.id}>
              <div className="flex justify-between gap-3 text-xs">
                <span>
                  {p.kind} · {new Date(p.created_at).toLocaleDateString("en-US")}
                </span>
                <strong className={p.status === "approved" ? "text-teal" : p.status === "rejected" ? "text-red" : "text-muted"}>
                  {p.status}
                </strong>
              </div>
              <a className="mt-2 block break-words font-medium hover:underline" href={p.evidence} target="_blank" rel="noopener noreferrer">
                {p.title} ↗
              </a>
              {p.review_note && <p className="mt-2 break-words text-muted">{p.review_note}</p>}
            </article>
          ))}
          <Button variant="secondary" size="sm" className="mt-4" onClick={state.reload} disabled={state.loading}>
            Refresh history
          </Button>
        </Card>
        <ButtonLink variant="ghost" href="/explore" arrow>
          Browse community work
        </ButtonLink>
      </aside>
    </div>
  );
}
