"use client";

import { useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { AccessGateAbi, RLO_BALANCE, ReputationPassportAbi, RloTokenAbi, SCORING, SMART_ENGAGEMENT, TIERS } from "@rialfi/core/client";
import { api, mediaSrc, type EngagementRow, type MyEngagements, type SubmissionDetail } from "@/lib/api";
import { chainFaucet, chainName, explorerUrl, useWallet } from "@/lib/wallet";
import { useApi } from "@/lib/use-api";
import { PLATFORM_NAME, STATUS_COPY, clip, dateShort, num, pct, rlo, shortAddr, timeLeft, weight } from "@/lib/format";
import { ScoreExplainer } from "@/components/explainer";
import { ConnectModal } from "@/components/shell";
import { nextTierSentence } from "@/components/tier";
import { ConnectedAccounts } from "@/components/accounts";
import { Avatar, NumberTicker } from "@/components/fx";
import { Badge, Button, Card, Empty, Modal, Notice, PanelHead, ProgressBar, Skeleton, Spinner, cx, fieldCls } from "@/components/ui";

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
interface Gate {
  gate_id: string;
  name: string;
  min_tier: number;
  min_rep_score: number;
  min_mindshare_bps: number;
  max_claims: number | null;
  claimed_count: number;
  campaign_slug: string | null;
}
interface GateCheck {
  eligible: boolean;
  alreadyClaimed: boolean;
  missingRequirements: Array<{ key: string; label: string }>;
  needsProof: boolean;
}

const tierName = (t: number) => TIERS[t]?.name ?? `Tier ${t}`;

/* ------------------------------------------------------------ passport card */

function PassportCard() {
  const w = useWallet();
  const me = w.me!;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "teal" | "red"; text: string } | null>(null);
  const onchain = w.config?.rloMode === "onchain";
  const canMint = onchain && me.latestEpoch?.finalized && me.tier > 0;

  const mint = async () => {
    if (!me.latestEpoch || !w.config?.chain) return;
    setBusy(true);
    setMsg(null);
    try {
      const p = await api<{ leaf: Record<string, string | number>; proof: Hex[] }>(`/v1/epochs/${me.latestEpoch.epochId}/proof/${w.address}`);
      await w.write({ address: w.config.chain.ReputationPassport as Address, abi: ReputationPassportAbi, functionName: "mintOrSyncPassport", args: [me.latestEpoch.epochId, { ...p.leaf, epochPointsScaled: BigInt(p.leaf.epochPointsScaled!) }, p.proof] });
      setMsg({ tone: "teal", text: "Your Passport is up to date on chain." });
    } catch (e) {
      setMsg({ tone: "red", text: (e as Error).message.split("\n")[0]! });
    } finally {
      setBusy(false);
    }
  };

  const pillars: Array<[string, number, number, string]> = [
    ["Content", me.pillars.social, SCORING.rep.social, "Scores of your passing posts"],
    ["On-chain", me.pillars.onchain, SCORING.rep.chain, "Activity from this wallet"],
    ["Trust", me.pillars.trust, SCORING.rep.trust, "Streaks, clean history, referrals"],
  ];

  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      {/* The Passport itself: a soulbound token, drawn as a solid ink card in both themes, teal along its top edge. */}
      <div className="relative overflow-hidden border-t-2 border-[#4fd1c5] bg-[#0a0d12] p-6 text-[#edf0f3] dark:bg-[#0d1219]">
        <div className="relative flex items-center justify-between gap-4 text-xs text-[#9ba5b0]">
          <span className="flex items-center gap-2.5">
            <Avatar seed={me.address} label={me.identities.find((i) => i.platform === "x_manual")?.handle ?? me.displayName ?? "R"} src={mediaSrc(me.avatarUrl)} size={30} />
            Reputation Passport
          </span>
          <span className="code">{shortAddr(me.address)}</span>
        </div>
        <div className="relative mt-6 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs text-[#9ba5b0]">{me.ranking.rank > 0 ? `Rank #${num(me.ranking.rank)} of ${num(me.ranking.ranked)}` : "Not ranked yet"}</div>
            <div className="truncate text-[2rem] font-semibold leading-tight tracking-[-0.04em]">{me.tierName}</div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-[2rem] font-semibold leading-tight tracking-[-0.04em]">
              <NumberTicker value={me.ranking.totalPoints} format={(n) => num(n, 1)} />
            </div>
            <div className="text-xs text-[#9ba5b0]">total points</div>
          </div>
        </div>
        <ol data-fx="seq" className="relative mt-6 grid grid-cols-7 gap-1" aria-label="Tiers">
          {TIERS.map((t) => (
            <li key={t.id} title={t.id === 0 ? t.perks : `${t.name}: top ${t.topPct}% by total points`}>
              <div className={cx("h-1 rounded-[1px]", t.id > 0 && t.id <= me.tier ? "bg-[#4fd1c5]" : t.id === me.tier ? "bg-[#edf0f3]" : "bg-white/15")} />
              <div className={cx("mt-1.5 truncate text-[10px]", t.id === me.tier ? "text-[#edf0f3]" : "text-[#6f7883]")}>{t.name}</div>
            </li>
          ))}
        </ol>
        <p className="relative mt-4 text-xs text-[#9ba5b0]">{nextTierSentence(me.ranking)}</p>
        {me.pointsFrom && me.ranking.totalPoints > 0 && (
          <dl data-fx="cols" className="relative mt-5 grid grid-cols-2 gap-4 border-t border-white/10 pt-4 text-xs">
            <div>
              <dt className="text-[#9ba5b0]">From quality</dt>
              <dd className="num mt-0.5 text-base font-semibold text-[#edf0f3]">
                {num(me.pointsFrom.quality, 1)}
                <span className="ml-1.5 text-xs font-normal text-[#9ba5b0]">{weight(me.pointsFrom.quality / me.ranking.totalPoints)}</span>
              </dd>
            </div>
            <div>
              <dt className="text-[#9ba5b0]">From engagement</dt>
              <dd className="num mt-0.5 text-base font-semibold text-[#edf0f3]">
                {num(me.pointsFrom.engagement, 1)}
                <span className="ml-1.5 text-xs font-normal text-[#9ba5b0]">{weight(me.pointsFrom.engagement / me.ranking.totalPoints)}</span>
              </dd>
            </div>
          </dl>
        )}
      </div>
      <div className="space-y-4 p-6">
        <div className="text-sm font-semibold">Reputation score <span className="num ml-1 font-normal text-muted">{num(me.repScore)} of 1,000</span></div>
        {pillars.map(([label, value, wgt, hint]) => (
          <div key={label}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
              <span>
                {label} <span className="text-xs text-muted">counts {weight(wgt)}</span>
              </span>
              <span className="num text-[13px]">{num(value)}</span>
            </div>
            <ProgressBar value={(value / 1000) * 100} tone="teal" label={label} />
            <p className="mt-1 text-xs text-muted">{hint}</p>
          </div>
        ))}
        <p className="border-t border-line pt-4 text-[13px] text-muted">
          Updated every {SCORING.epochDays} days, when an epoch closes, and anchored on chain. The Passport cannot be transferred.
        </p>
        {canMint && (
          <Button onClick={mint} loading={busy} variant="secondary" size="sm">
            Update Passport on chain (epoch {me.latestEpoch!.epochId})
          </Button>
        )}
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------ smart engagement */

function EngagementList({ rows, dir }: { rows: EngagementRow[]; dir: "given" | "received" }) {
  if (!rows.length) return <p className="py-3 text-[13px] text-muted">{dir === "given" ? "Nothing logged this epoch." : "No ranked creator has replied to or quoted you this epoch."}</p>;
  return (
    <ul data-fx="rows" className="divide-y divide-line">
      {rows.slice(0, 6).map((r) => (
        <li key={r.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
          <div className="min-w-0">
            <div className="truncate">
              <span className="text-muted">{r.kind === "quote" ? (dir === "given" ? "You quoted" : "Quoted by") : dir === "given" ? "You replied to" : "Reply from"}</span>{" "}
              <b>{r.other_handle ? `@${r.other_handle}` : (r.other_name ?? shortAddr(r.other_address))}</b>
            </div>
            <a href={r.engager_post_url} target="_blank" rel="noreferrer" className="mt-0.5 block truncate text-[13px] text-muted hover:text-ink">
              {clip(r.excerpt, 90)}
            </a>
          </div>
          <div className="shrink-0 text-right">
            <div className="num">+{num(r.weight, 2)}</div>
            <div className="text-[11px] text-faint">{tierName(r.engager_tier)}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function SmartEngagement() {
  const w = useWallet();
  const data = useApi<MyEngagements>("/v1/engagements/me");
  const [url, setUrl] = useState("");
  const [demoText, setDemoText] = useState("");
  const [demoTarget, setDemoTarget] = useState("");
  const [demoKind, setDemoKind] = useState<"quotes" | "replyTo">("quotes");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "teal" | "red"; text: string } | null>(null);
  const linked = w.me!.identities.some((i) => i.platform === "x_manual");
  const demo = !!w.config?.demoMode;
  const d = data.data;

  const send = async () => {
    setMsg(null);
    setBusy(true);
    try {
      const demoContent = demo && demoText.trim() ? { text: demoText.trim(), [demoKind]: demoTarget.trim() || undefined } : undefined;
      const r = await api<{ kind: string; weight: number; engagerTierName: string }>("/v1/engagements", { body: { url: url.trim(), demoContent } });
      setMsg({ tone: "teal", text: `Counted: a ${r.kind} worth ${num(r.weight, 2)} to the creator you engaged with.` });
      setUrl("");
      setDemoText("");
      setDemoTarget("");
      await data.reload();
    } catch (e) {
      setMsg({ tone: "red", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <PanelHead title="Smart engagement" id="engagement">
        When a ranked creator replies to or quotes your scored post on X, it counts toward your mindshare. Higher tiers weigh more.
      </PanelHead>
      <dl data-fx="cols" className="mt-5 grid grid-cols-3 gap-4 border-y border-line py-4">
        <div>
          <dt className="text-xs text-muted">Received this epoch</dt>
          <dd className="mt-1 text-xl">{d ? <NumberTicker value={d.score} format={(n) => num(n, 2)} /> : <span className="num">…</span>}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Live mindshare</dt>
          <dd className="num mt-1 text-xl">{d ? pct(d.mindshareBps) : "…"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Logged today</dt>
          <dd className="num mt-1 text-xl">{d ? `${d.loggedToday}/${d.dailyCap}` : "…"}</dd>
        </div>
      </dl>

      <div className="mt-5 space-y-3">
        <div className="text-sm font-semibold">Log a reply or quote you made</div>
        {!linked ? (
          <p className="text-[13px] text-muted">Link your X account above first.</p>
        ) : (
          <>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://x.com/you/status/…" className={cx(fieldCls, "h-10 text-sm")} aria-label="Link to your reply or quote on X" />
            {demo && (
              <div className="space-y-2 rounded-[var(--radius-control)] bg-sunken p-3">
                <div className="text-xs text-muted">Demo mode: describe the post instead of fetching it from X.</div>
                <textarea value={demoText} onChange={(e) => setDemoText(e.target.value)} rows={2} placeholder="What your reply or quote says" className={cx(fieldCls, "py-2 text-sm")} />
                <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2">
                  <select value={demoKind} onChange={(e) => setDemoKind(e.target.value as "quotes" | "replyTo")} className={cx(fieldCls, "h-10 text-sm")} aria-label="Kind">
                    <option value="quotes">Quotes</option>
                    <option value="replyTo">Replies to</option>
                  </select>
                  <input value={demoTarget} onChange={(e) => setDemoTarget(e.target.value)} placeholder="Link of the scored post" className={cx(fieldCls, "h-10 text-sm")} aria-label="Link of the scored post" />
                </div>
              </div>
            )}
            <Button onClick={send} loading={busy} disabled={!url.trim()} size="sm" variant="secondary">
              Log it
            </Button>
          </>
        )}
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        <p className="text-xs text-muted">
          Quotes count {num(SMART_ENGAGEMENT.kindWeight.quote, 1)}, replies {num(SMART_ENGAGEMENT.kindWeight.reply, 1)}, times the tier weight of whoever engaged. The same pair counts {SMART_ENGAGEMENT.perPairCap} times per epoch, each half the last.
          Replies under {SMART_ENGAGEMENT.minChars} characters, likes and reposts do not count.
        </p>
      </div>

      {d && (
        <div className="mt-5 grid gap-5 border-t border-line pt-4 sm:grid-cols-2">
          <div>
            <div className="text-xs font-semibold text-muted">Received</div>
            <EngagementList rows={d.received} dir="received" />
          </div>
          <div>
            <div className="text-xs font-semibold text-muted">Given</div>
            <EngagementList rows={d.given} dir="given" />
          </div>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------ access gates */

function GateRow({ g }: { g: Gate }) {
  const w = useWallet();
  const chk = useApi<GateCheck>(w.address ? `/v1/gates/${g.gate_id}/check?address=${w.address}` : null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const claim = async () => {
    setBusy(true);
    setErr(null);
    try {
      let txHash: Hex | undefined;
      if (w.config?.rloMode === "onchain" && w.config.chain) {
        if (chk.data?.needsProof) throw new Error("This gate needs a mindshare proof. Claim it through the contract with your epoch proof.");
        txHash = await w.write({ address: w.config.chain.AccessGate as Address, abi: AccessGateAbi, functionName: "claimAccessSpot", args: [BigInt(g.gate_id)] });
      }
      await api(`/v1/gates/${g.gate_id}/claim`, { body: { txHash } });
      await chk.reload();
    } catch (e) {
      setErr((e as Error).message.split("\n")[0]!);
    } finally {
      setBusy(false);
    }
  };
  const c = chk.data;
  const left = g.max_claims !== null ? g.max_claims - g.claimed_count : null;
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="font-semibold">{g.name}</div>
        <div className="mt-0.5 text-[13px] text-muted">
          {tierName(g.min_tier)} tier or higher
          {g.min_rep_score > 0 && (
            <>
              , reputation <span className="tabular-nums">{g.min_rep_score}</span>
            </>
          )}
          {left !== null && (
            <>
              , <span className="tabular-nums">{left}</span> of <span className="tabular-nums">{g.max_claims}</span> spots left
            </>
          )}
        </div>
        {c && !c.eligible && !c.alreadyClaimed && c.missingRequirements.length > 0 && <div className="mt-1.5 text-[13px] text-amber">Still needed: {c.missingRequirements.map((m) => m.label.charAt(0).toLowerCase() + m.label.slice(1)).join("; ")}</div>}
        {err && <div className="mt-1.5 text-[13px] text-red">{err}</div>}
      </div>
      <div className="shrink-0">
        {!c ? (
          <Spinner className="text-muted" />
        ) : c.alreadyClaimed ? (
          <span className="text-sm font-semibold text-teal">Claimed</span>
        ) : c.eligible ? (
          <Button size="sm" variant="teal" onClick={claim} loading={busy}>
            Claim
          </Button>
        ) : (
          <span className="text-sm text-muted">Locked</span>
        )}
      </div>
    </li>
  );
}

/* ------------------------------------------------------------ history + appeals */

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

/* ------------------------------------------------------------ $RLO */

const LEDGER: Record<string, string> = {
  submission_deposit: "Submission deposit",
  submission_pass_refund: "Deposit returned (passed)",
  submission_slop_slash: "Deposit kept (failed)",
  checkin_deposit: "Check-in stake",
  checkin_milestone_refund: "Stake returned (7-day streak)",
  engagement_refresh_fee: "Engagement refresh",
  dispute_bond: "Appeal bond",
  dispute_refund: "Appeal bond returned",
  welcome_grant: "Welcome: wallet + X",
  checkin_reward: "Daily check-in",
  submission_fee: "Submission fee",
};

function RloPanel() {
  const w = useWallet();
  const ledger = useApi<{
    summary: Record<string, string | null>;
    entries: Array<{ id: string; tx_type: string; amount_atto: string; created_at: string; excerpt: string | null; onchain_tx_hash: string | null; payout_status: string | null }>;
  }>("/v1/rlo/ledger");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const onchain = w.config?.rloMode === "onchain";
  const chainId = w.config?.chain?.chainId;
  const token = w.config?.chain?.RloToken as string | undefined;
  const faucet = async () => {
    setBusy(true);
    try {
      const r = await api<{ simulated: boolean; message?: string }>("/v1/dev/faucet", { body: {} });
      setMsg(r.simulated ? r.message! : "Sent 50 test $RLO and some gas to your wallet.");
      void ledger.reload();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const s = ledger.data?.summary;
  const rules = w.config?.rloBalance;
  // The header balance and this panel read the same source: reload when the profile reloads.
  const meBalance = w.me?.rlo.balanceAtto;
  const reloadLedger = ledger.reload;
  useEffect(() => {
    if (meBalance !== undefined) void reloadLedger();
  }, [meBalance, reloadLedger]);
  // Grants and rewards land a few seconds after they are earned: look again while any is on its way.
  const incoming = BigInt(s?.incomingAtto ?? "0");
  useEffect(() => {
    if (!onchain || incoming === 0n) return;
    const t = setTimeout(() => void reloadLedger(), 8000);
    return () => clearTimeout(t);
  }, [onchain, incoming, reloadLedger, ledger.data]);
  const tokenUrl = token ? explorerUrl(chainId, "token", token) : null;
  return (
    <Card>
      <PanelHead
        title="$RLO"
        id="rlo"
        action={
          onchain &&
          w.config?.faucet && (
            <Button size="sm" variant="secondary" onClick={faucet} loading={busy}>
              Get test $RLO
            </Button>
          )
        }
      >
        {rules &&
          (onchain
            ? `The $RLO token on ${chainName(chainId)}, held in your wallet. ${rlo(rules.welcomeGrant)} on your first Sign in with X, ${rules.checkinRewardMin} to ${rules.checkinRewardMax} $RLO for each daily check-in, ${rlo(rules.submitFee)} per submitted post.`
            : `In-app balance for this wallet. ${rlo(rules.welcomeGrant)} on your first Sign in with X, ${rules.checkinRewardMin} to ${rules.checkinRewardMax} $RLO for each daily check-in, ${rlo(rules.submitFee)} per submitted post.`)}
      </PanelHead>
      {msg && <p className="mt-3 text-[13px] text-muted">{msg}</p>}
      {s && (
        <div className="mt-4">
          <p className="text-xs text-muted">{onchain ? "In your wallet" : "Balance"}</p>
          <p className="num mt-1 text-3xl font-semibold tracking-tight">{s.balanceAtto === null ? "Unavailable" : rlo(s.balanceAtto ?? s.netAtto ?? "0")}</p>
          {onchain && s.balanceAtto === null && <p className="mt-1 text-xs text-muted">The network did not answer. Try again in a moment.</p>}
          <dl data-fx="rows" className="mt-3 divide-y divide-line text-sm">
            {[
              ...(onchain && incoming > 0n ? [["On its way to your wallet", s.incomingAtto ?? "0"]] : []),
              ["Earned", s.earnedAtto ?? "0"],
              ["Spent on fees and bonds", s.spentAtto ?? "0"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 py-2">
                <dt className="text-muted">{k}</dt>
                <dd className="num">{rlo(v!)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-semibold">All movements</summary>
        <ul className="mt-2 divide-y divide-line">
          {(ledger.data?.entries ?? []).map((e) => {
            const neg = e.amount_atto.startsWith("-");
            const txUrl = e.onchain_tx_hash ? explorerUrl(chainId, "tx", e.onchain_tx_hash) : null;
            const waiting = e.payout_status === "pending" || e.payout_status === "sending";
            return (
              <li key={e.id} className="flex justify-between gap-3 py-2">
                <span>
                  {LEDGER[e.tx_type] ?? e.tx_type}
                  <span className="block text-xs text-muted">
                    {dateShort(e.created_at)}
                    {waiting && ", sending"}
                    {e.payout_status === "failed" && ", not sent yet"}
                    {txUrl && (
                      <>
                        {", "}
                        <a className="underline" href={txUrl} target="_blank" rel="noreferrer">
                          transaction
                        </a>
                      </>
                    )}
                  </span>
                </span>
                <span className={cx("num text-[13px]", neg ? "text-ink" : "text-teal")}>{e.amount_atto === "0" ? "0" : `${neg ? "−" : "+"}${rlo(e.amount_atto.replace("-", ""))}`}</span>
              </li>
            );
          })}
          {ledger.data?.entries.length === 0 && <li className="py-2 text-muted">No $RLO movements yet.</li>}
        </ul>
      </details>
      {onchain ? (
        <p className="mt-3 text-xs text-muted">
          Grants and rewards are sent from the RialFi treasury to the wallet connected here. Paying a fee is a transfer you confirm in your wallet, with gas in {chainName(chainId)} ETH
          {chainFaucet(chainId) && (
            <>
              {" "}
              (
              <a className="underline" href={chainFaucet(chainId)!} target="_blank" rel="noreferrer">
                get test ETH
              </a>
              )
            </>
          )}
          .{" "}
          {token &&
            (tokenUrl ? (
              <a className="underline" href={tokenUrl} target="_blank" rel="noreferrer">
                Token contract
              </a>
            ) : (
              <span className="num">Token {token}</span>
            ))}
        </p>
      ) : (
        <p className="mt-3 text-xs text-muted">$RLO here is a balance kept by RialFi, not a token on a chain yet. It cannot be withdrawn or sent.</p>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------ page */

/** The Passport before a wallet is connected: the real card, with nothing on it yet. */
function BlankPassport() {
  return (
    <div aria-hidden className="relative aspect-[1.6/2.2] w-full max-w-[22rem] justify-self-center overflow-hidden rounded-[14px] border-t-2 border-[#4fd1c5] bg-[#0a0d12] p-7 text-[#edf0f3] shadow-[0_40px_80px_-40px_rgb(0_0_0/0.6)] lg:justify-self-end">
      <div className="text-[13px] font-semibold tracking-[0.08em]">REPUTATION PASSPORT</div>
      <div className="mt-1 text-xs text-[#99a1aa]">Soulbound. Cannot be transferred.</div>
      <div className="mt-12 text-[120px] font-semibold leading-none tracking-[-0.08em] text-white/90">R</div>
      <div className="absolute inset-x-7 bottom-16">
        <ol data-fx="seq" className="grid grid-cols-6 gap-1.5">
          {TIERS.filter((t) => t.id > 0).map((t) => (
            <li key={t.id}>
              <div className="h-1 rounded-[1px] bg-white/15" />
              <div className="mt-1.5 truncate text-[10px] text-[#687079]">{t.name}</div>
            </li>
          ))}
        </ol>
      </div>
      <div className="absolute inset-x-7 bottom-6 flex justify-between text-[11px] text-[#687079]">
        <span>RIALFI ON RIALO</span>
        <span>Not minted</span>
      </div>
    </div>
  );
}

export default function Passport() {
  const w = useWallet();
  const subs = useApi<MySubmission[]>(w.address ? "/v1/submissions" : null);
  const gates = useApi<Gate[]>("/v1/gates");
  const [open, setOpen] = useState(false);
  if (!w.ready) return null;
  if (!w.address)
    return (
      <div className="grid items-center gap-12 py-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:py-12">
        <div className="max-w-xl">
          <h1 data-fx="title" className="text-4xl sm:text-[52px] sm:leading-[1.02]">Your Passport</h1>
          <p className="mt-4 leading-relaxed text-muted">
            A soulbound token that carries your tier, your total points and the reason behind every score. It updates when an epoch closes, every {SCORING.epochDays} days, and cannot be transferred.
          </p>
          <Button className="mt-8" size="lg" arrow onClick={() => setOpen(true)}>
            Connect wallet
          </Button>
          <dl data-fx="cols" className="mt-10 grid max-w-md grid-cols-3 gap-6 border-t border-line pt-6">
            {(
              [
                ["Content", SCORING.rep.social],
                ["On-chain", SCORING.rep.chain],
                ["Trust", SCORING.rep.trust],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="label">{k}</dt>
                <dd className="num mt-1.5 text-2xl font-semibold tracking-[-0.04em]">{weight(v)}</dd>
                <dd className="text-xs text-muted">of reputation</dd>
              </div>
            ))}
          </dl>
          <ConnectModal open={open} onClose={() => setOpen(false)} />
        </div>
        <BlankPassport />
      </div>
    );
  if (!w.me) return <Skeleton className="h-96" />;
  return (
    <div className="space-y-8">
      <h1 data-fx="title" className="text-4xl sm:text-[52px] sm:leading-[1.02]">Passport</h1>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
        <div className="min-w-0 space-y-6">
          <PassportCard />
          <ConnectedAccounts />
          <SmartEngagement />
          <RloPanel />
        </div>
        <div className="min-w-0 space-y-6">
          <Card>
            <PanelHead title="Partner access">Partners open these to Passport holders by tier. No forms, no payment per post.</PanelHead>
            <ul data-fx="rows" className="mt-5 divide-y divide-line">{gates.data ? gates.data.map((g) => <GateRow key={g.gate_id} g={g} />) : <Skeleton className="h-24" />}</ul>
          </Card>
          <Card>
            <PanelHead title="Your posts">Open one to see what each judge said. You can appeal a score for 48 hours.</PanelHead>
            <ul data-fx="rows" className="mt-2 divide-y divide-line">
              {subs.loading ? (
                <Skeleton className="mt-3 h-24" />
              ) : subs.data?.length ? (
                subs.data.map((s) => <HistoryItem key={s.id} s={s} />)
              ) : (
                <li className="list-none">
                  <Empty title="No posts yet">{w.config?.rloMode === "onchain" ? `Each post costs ${rlo(RLO_BALANCE.submitFee)}, sent from your wallet.` : `Each post costs ${rlo(RLO_BALANCE.submitFee)} from your balance.`}</Empty>
                </li>
              )}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
