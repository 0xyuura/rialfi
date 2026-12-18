"use client";

import { useState } from "react";
import type { Address, Hex } from "viem";
import { RLO_BALANCE } from "@rialfi/core/client";
import { RloTokenAbi } from "@rialfi/core/client";
import { api, type SubmissionDetail } from "@/lib/api";
import { useWallet } from "@/lib/wallet";
import { useApi } from "@/lib/use-api";
import { PLATFORM_NAME, STATUS_COPY, clip, dateShort, num, rlo, timeLeft } from "@/lib/format";
import { ScoreExplainer } from "./explainer";
import { NumberTicker } from "./fx";
import { Badge, Button, ButtonLink, Card, Empty, Modal, Notice, PanelHead, Skeleton, cx, fieldCls } from "./ui";

interface MySubmission {
  id: string;
  platform: string;
  canonical_url: string;
  excerpt: string;
  status: string;
  points: number;
  deposit_atto: string;
  deposit_status: string;
  used_free_voucher: boolean;
  submitted_at: string;
  scored_at: string | null;
  campaign_title: string | null;
}

function AppealModal({ s, onClose, onDone }: { s: SubmissionDetail; onClose: () => void; onDone: () => void }) {
  const w = useWallet();
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const bond = BigInt(w.config?.rlo.disputeBond ?? "0");
  const send = async () => {
    setErr(null);
    try {
      setBusy("Sending…");
      const base = { submissionId: s.id, reasonCode: "MISSCORED_AI", evidence: evidence.trim() };
      let r = await api<{ requiresTx?: boolean; to?: Address; calldata?: Hex; bondAtto?: string }>("/v1/disputes", { body: base });
      if (r.requiresTx && r.to && r.calldata && w.config?.chain) {
        setBusy("Approve the $RLO bond in your wallet…");
        await w.write({ address: w.config.chain.RloToken as Address, abi: RloTokenAbi, functionName: "approve", args: [r.to, BigInt(r.bondAtto!)] });
        setBusy("Opening the appeal on chain…");
        const txHash = await w.sendTx(r.to, r.calldata);
        r = await api("/v1/disputes", { body: { ...base, txHash } });
      }
      onDone();
    } catch (e) {
      setErr((e as Error).message.split("\n")[0]!);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal open onClose={onClose} title="Appeal this score">
      <p className="text-sm text-muted">
        Five AI judges will score the post again. The appeal needs a bond of <b className="tabular-nums text-ink">{rlo(bond)}</b>. If they agree the score was wrong, the bond comes back with a bonus of up to 50%. If not, it is kept: half to the incentive pool, half to the treasury.
      </p>
      <label className="mt-5 block">
        <span className="text-sm font-semibold">What did the judges get wrong?</span>
        <textarea
          value={evidence}
          onChange={(e) => setEvidence(e.target.value)}
          rows={4}
          maxLength={2000}
          placeholder="For example: the post includes an original diagram that was not counted."
          className={cx(fieldCls, "mt-1.5 py-2.5 text-sm")}
        />
      </label>
      {s.disputeDeadline && <p className="mt-2 text-xs text-muted">Appeal window: {timeLeft(s.disputeDeadline)}</p>}
      {err && <Notice tone="red" className="mt-3">{err}</Notice>}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={send} loading={!!busy} disabled={evidence.trim().length < 10}>
          {busy ?? `Appeal with ${rlo(bond)} bond`}
        </Button>
      </div>
    </Modal>
  );
}

const DEPOSIT_COPY: Record<string, string> = { refunded: "80% returned", slashed: "kept", held: "held until scored" };

function HistoryItem({ s }: { s: MySubmission }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [appeal, setAppeal] = useState(false);
  const sc = STATUS_COPY[s.status] ?? { label: s.status, tone: "muted" as const };
  const toggle = async () => {
    setOpen((o) => !o);
    if (!detail) setDetail(await api<SubmissionDetail>(`/v1/submissions/${s.id}`));
  };
  const canAppeal = detail && ["scored", "gate_failed"].includes(detail.status) && !detail.dispute && detail.disputeDeadline && new Date(detail.disputeDeadline) > new Date();
  const appealStatus = detail?.dispute ? ({ upheld: ["Appeal upheld", "teal"], rejected: ["Appeal rejected", "red"] } as const)[detail.dispute.status as "upheld" | "rejected"] ?? (["Appeal in review", "amber"] as const) : null;
  return (
    <li>
      <button onClick={toggle} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-4 text-left" aria-expanded={open}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
            <Badge tone={sc.tone}>{sc.label}</Badge>
            <span>{dateShort(s.submitted_at)}</span>
            <span>{PLATFORM_NAME[s.platform]}</span>
            {s.campaign_title && <span className="truncate">{s.campaign_title}</span>}
          </div>
          <p className="mt-1.5 line-clamp-2 text-sm">{clip(s.excerpt, 150)}</p>
        </div>
        <div className="text-right">
          <div className="text-lg">{s.points > 0 ? <NumberTicker value={s.points} format={(n) => num(n, 1)} /> : <span className="num">0</span>}</div>
          <div className="text-[11px] text-muted">points</div>
        </div>
      </button>
      {open && (
        <div className="pb-6">
          {!detail ? (
            <Skeleton className="h-40" />
          ) : (
            <div className="rounded-[var(--radius-control)] bg-sunken/60 p-5">
              <ScoreExplainer ex={detail.explainer} evaluations={detail.modelEvaluations} />
              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line pt-4 text-[13px] text-muted">
                <a href={detail.canonicalUrl} target="_blank" rel="noreferrer" className="font-medium underline decoration-line-strong underline-offset-4 hover:decoration-ink">
                  Open the post ↗
                </a>
                {detail.deposit.feeAtto && detail.deposit.feeAtto !== "0" ? (
                  <span>
                    Fee <span className="tabular-nums">{rlo(detail.deposit.feeAtto)}</span>
                  </span>
                ) : detail.deposit.usedFreeVoucher ? (
                  <span>Free first post</span>
                ) : (
                  detail.deposit.atto !== "0" && (
                    <span>
                      Deposit <span className="tabular-nums">{rlo(detail.deposit.atto)}</span>, {DEPOSIT_COPY[detail.deposit.status] ?? detail.deposit.status}
                    </span>
                  )
                )}
                {appealStatus && <Badge tone={appealStatus[1]}>{appealStatus[0]}</Badge>}
                {canAppeal && (
                  <Button size="sm" variant="secondary" onClick={() => setAppeal(true)} className="ml-auto">
                    Appeal ({timeLeft(detail.disputeDeadline)})
                  </Button>
                )}
              </div>
              {detail.dispute?.resolution_notes && <p className="mt-3 text-[13px] text-muted">{detail.dispute.resolution_notes}</p>}
            </div>
          )}
        </div>
      )}
      {appeal && detail && (
        <AppealModal
          s={detail}
          onClose={() => setAppeal(false)}
          onDone={async () => {
            setAppeal(false);
            setDetail(await api<SubmissionDetail>(`/v1/submissions/${s.id}`));
          }}
        />
      )}
    </li>
  );
}

/** Your posts, newest first: open one to read each judge's reasons, and appeal a score within 48 hours. */
export function MyPosts() {
  const w = useWallet();
  const subs = useApi<MySubmission[]>(w.address ? "/v1/submissions" : null);
  return (
    <Card>
      <PanelHead title="Your posts" id="posts">
        Open one to see what each judge said. You can appeal a score for 48 hours.
      </PanelHead>
      <ul data-fx="rows" className="mt-2 divide-y divide-line">
        {subs.loading ? (
          <Skeleton className="mt-3 h-24" />
        ) : subs.data?.length ? (
          subs.data.map((s) => <HistoryItem key={s.id} s={s} />)
        ) : (
          <li className="list-none">
            <Empty
              title="No posts yet"
              action={
                <ButtonLink href="/campaigns" variant="secondary">
                  Pick a campaign
                </ButtonLink>
              }
            >
              {w.config?.rloMode === "onchain" ? `Submit from a campaign page. Each post costs ${rlo(RLO_BALANCE.submitFee)}, sent from your wallet.` : `Submit from a campaign page. Each post costs ${rlo(RLO_BALANCE.submitFee)} from your balance.`}
            </Empty>
          </li>
        )}
      </ul>
    </Card>
  );
}
