"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { RLO_BALANCE, RloTokenAbi, SCORING, TIERS } from "@rialfi/core/client";
import { api, ApiErr, type CampaignCard, type SubmissionDetail } from "@/lib/api";
import { chainFaucet, chainName, explorerUrl, useWallet, walletError } from "@/lib/wallet";
import { useApi } from "@/lib/use-api";
import { PLATFORM_NAME, STATUS_COPY, num, rlo } from "@/lib/format";
import { ScoreExplainer } from "@/components/explainer";
import { ConnectModal } from "@/components/shell";
import { Badge, Button, ButtonLink, Card, Field, Metric, Notice, PanelHead, Spinner, cx, fieldCls } from "@/components/ui";

interface Preflight {
  eligible: boolean;
  blockReason: string | null;
  duplicateSimilarity: number;
  /** The flat submission fee, and the balance it comes from (the wallet's $RLO on chain). */
  feeAtto: string;
  balanceAtto: string | null;
  warnings: string[];
  checks: Array<{ key: string; label: string; ok: boolean; detail?: string }>;
  submissionHash: Hex;
  platform: string;
  quota: { dailyUsed: number; dailyMax: number; weeklyUsed: number; weeklyMax: number };
  preview: { text: string; author: string; media: string[]; engagement: { likes: number; reposts: number; replies: number; impressions: number }; canonicalUrl: string };
  estimate: { lowPoints: number; highPoints: number };
  /** On chain: the wallet sends feeAtto of `token` to `treasury`, then submits with the hash. */
  payment: { token: Address; treasury: Address; chainId: number } | null;
}

/**
 * A fee transfer that has not paid for a post yet (the submit failed after it went through, or the
 * post turned out over the limit). The next submit reuses it instead of asking the wallet again.
 */
const unusedFeeKey = (address: string) => `rialfi.unusedFee.${address.toLowerCase()}`;

/** RialFi takes posts from X only. */
/** Adds https:// to a pasted link that has none, as people often copy x.com/... without it. */
function normalizeUrl(raw: string): string {
  const t = raw.trim();
  return t && !/^[a-z][a-z0-9+.-]*:\/\//i.test(t) && /^(www\.|mobile\.)?(x|twitter)\.com\//i.test(t) ? `https://${t}` : t;
}

/** "x_manual" only for a link to one post (x.com/<handle>/status/<id>); "profile" for any other X link. */
function detect(url: string): "x_manual" | "profile" | "other" | null {
  try {
    const u = new URL(normalizeUrl(url));
    if (!/(^|\.)(x|twitter)\.com$/.test(u.hostname.toLowerCase())) return "other";
    return /^\/[A-Za-z0-9_]{1,15}\/status(es)?\/\d+/.test(u.pathname) ? "x_manual" : "profile";
  } catch {
    return null;
  }
}

const STEPS = ["Paste the link", "Automatic checks", "Confirm"] as const;
function Stepper({ step }: { step: 1 | 2 | 3 }) {
  return (
    <ol data-fx="seq" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm" aria-label="Submission steps">
      {STEPS.map((n, i) => {
        const s = i + 1;
        const state = s < step ? "done" : s === step ? "current" : "todo";
        return (
          <li key={n} aria-current={state === "current" ? "step" : undefined} className={cx("flex items-center gap-2", state === "todo" ? "text-faint" : state === "done" ? "text-muted" : "font-semibold text-ink")}>
            <span className={cx("num grid size-5 place-items-center rounded-[4px] text-[11px]", state === "done" ? "bg-teal text-white dark:text-canvas" : state === "current" ? "bg-action text-action-ink" : "ring-1 ring-inset ring-line-strong")}>{state === "done" ? "✓" : s}</span>
            {n}
          </li>
        );
      })}
    </ol>
  );
}

/** What is wrong, for checks whose label describes the passing state. */
function blockText(pf: Preflight): string {
  const c = pf.checks.find((x) => x.key === pf.blockReason);
  switch (pf.blockReason) {
    case "new":
      return "You already submitted this post";
    case "duplicate":
      return `It is too close to a post already submitted this epoch (${(pf.duplicateSimilarity * 100).toFixed(1)}% similar, the limit is 88%)`;
    case "quota":
      return `You reached the limit: ${pf.quota.dailyUsed} of ${pf.quota.dailyMax} today, ${pf.quota.weeklyUsed} of ${pf.quota.weeklyMax} this week`;
    case "balance":
      return `Your $RLO balance does not cover the fee (${c?.detail ?? "balance too low"})`;
    case "fresh":
      return "The post is older than 14 days";
    case "mention":
      return "The post does not mention @RialoHQ";
    default:
      return c?.detail ?? c?.label ?? "A check did not pass";
  }
}

const FIX_LINK: Record<string, { href: string; label: string }> = {
  owner: { href: "/passport#accounts", label: "Link the account in Passport" },
  campaign: { href: "/campaigns", label: "Choose another campaign" },
  tier: { href: "/campaigns", label: "See beginner campaigns" },
  balance: { href: "/passport#rlo", label: "See your $RLO" },
};

function SubmitWizard() {
  const w = useWallet();
  const onchain = w.config?.rloMode === "onchain";
  const params = useSearchParams();
  const campaigns = useApi<CampaignCard[]>("/v1/campaigns");
  const [connectOpen, setConnectOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [url, setUrl] = useState("");
  const [campaign, setCampaign] = useState(params.get("campaign") ?? "");
  const [demoText, setDemoText] = useState("");
  const [demoQuotes, setDemoQuotes] = useState("");
  const [demoMedia, setDemoMedia] = useState("");
  const [pf, setPf] = useState<Preflight | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; status: string } | null>(null);
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);

  const detected = detect(url);
  const platform = detected === "x_manual" ? detected : null;
  const demo = Boolean(w.config?.demoMode);
  const myHandle = w.me?.identities.find((i) => i.platform === platform)?.handle;
  const body = useMemo(
    () => ({
      url: normalizeUrl(url),
      campaignSlug: campaign || undefined,
      demoContent: demo && demoText.trim() ? { text: demoText.trim(), mediaDescriptions: demoMedia.trim() ? [demoMedia.trim()] : [], likes: 12, reposts: 3, replies: 2, impressions: 900, quotes: demoQuotes.trim() || undefined } : undefined,
    }),
    [url, campaign, demo, demoText, demoMedia, demoQuotes],
  );

  // Poll until the judges are done.
  useEffect(() => {
    if (!result || ["duplicate_rejected", "rate_limited"].includes(result.status)) return;
    let stop = false;
    const tick = async () => {
      try {
        const d = await api<SubmissionDetail>(`/v1/submissions/${result.id}`);
        if (stop) return;
        setDetail(d);
        if (["evaluating", "escalated", "pending_fetch"].includes(d.status)) setTimeout(tick, 2000);
        else void w.refreshMe();
      } catch {
        if (!stop) setTimeout(tick, 4000);
      }
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!w.ready) return null;
  if (!w.address)
    return (
      <div className="grid gap-12 py-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:py-12">
        <div className="max-w-xl">
          <h1 data-fx="title" className="text-4xl sm:text-[52px] sm:leading-[1.02]">Submit a post</h1>
          <p className="mt-4 leading-relaxed text-muted">Paste the link to a post you wrote on X about Rialo. Your wallet is your RialFi account.{" "}
            {onchain
              ? `Signing in with X sends ${rlo(RLO_BALANCE.welcomeGrant)} to your wallet on ${chainName(w.config?.chain?.chainId)}, and each post costs ${rlo(RLO_BALANCE.submitFee)}.`
              : `Signing in with X adds ${rlo(RLO_BALANCE.welcomeGrant)} to your balance, and each post costs ${rlo(RLO_BALANCE.submitFee)}.`}
          </p>
          <Button className="mt-8" size="lg" arrow onClick={() => setConnectOpen(true)}>
            Connect wallet
          </Button>
          <ConnectModal open={connectOpen} onClose={() => setConnectOpen(false)} />
        </div>
        <ol data-fx="rows" className="border-t border-ink text-sm">
          {(
            [
              ["Paste the link", "From your own X account, signed in with X.", "X only"],
              ["Automatic checks", `Duplicates and the limit of ${SCORING.quotas.dailyMax} posts a day are caught here, before anything is charged.`, "Free"],
              ["Four gates", "About Rialo, accurate, rules kept, original. A post must pass all four.", "4 of 4"],
              ["Three judges", `The median of three scores. Two more join past ${SCORING.escalationSpread} points apart.`, "Median"],
              ["Your verdict", "Points, the reason for each gate and a tip for the next post.", "Reasons"],
            ] as const
          ).map(([k, d, f]) => (
            <li key={k} className="fx-edge grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 border-b border-line py-4">
              <div>
                <div className="font-medium">{k}</div>
                <div className="mt-1 text-[13px] leading-relaxed text-muted">{d}</div>
              </div>
              <div className="num text-right font-semibold">{f}</div>
            </li>
          ))}
        </ol>
      </div>
    );

  const runPreflight = async () => {
    setBusy("preflight");
    setErr(null);
    try {
      const r = await api<Preflight>("/v1/submissions/preflight", { body });
      setPf(r);
      setStep(2);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (!pf) return;
    setErr(null);
    const key = w.address ? unusedFeeKey(w.address) : null;
    try {
      let txHash: Hex | undefined;
      const fee = BigInt(pf.feeAtto);
      // Over-limit and duplicate outcomes are recorded server-side for free: never take a fee for them.
      if (onchain && pf.eligible && fee > 0n) {
        if (!pf.payment) throw new Error("The $RLO token is not configured on this server.");
        txHash = (key && (sessionStorage.getItem(key) as Hex | null)) || undefined;
        if (!txHash) {
          setBusy(`Confirm the ${rlo(fee)} transfer in your wallet…`);
          txHash = await w.write({ address: pf.payment.token, abi: RloTokenAbi, functionName: "transfer", args: [pf.payment.treasury, fee] });
          if (key) sessionStorage.setItem(key, txHash);
        }
      }
      setBusy("Sending to the judges…");
      const res = await api<{ submissionId: string; status: string }>("/v1/submissions", { body: { ...body, txHash } });
      if (key && res.status === "evaluating") sessionStorage.removeItem(key);
      setResult({ id: res.submissionId, status: res.status });
    } catch (e) {
      if (e instanceof ApiErr && e.code === "TX_USED" && key) {
        sessionStorage.removeItem(key);
        setErr("That transfer already paid for another post. Submit again to send a new one.");
        return;
      }
      const msg = e instanceof ApiErr ? e.message : walletError(e, w.config?.chain?.chainId);
      const short = (e instanceof ApiErr && e.code === "INSUFFICIENT_RLO") || /enough \$RLO|insufficient|exceeds balance|ERC20InsufficientBalance/i.test(msg);
      setErr(!short ? msg : `Not enough $RLO for the ${rlo(pf.feeAtto)} fee. Check in daily to earn more.`);
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    setResult(null);
    setDetail(null);
    setPf(null);
    setUrl("");
    setDemoText("");
    setDemoMedia("");
    setErr(null);
    setStep(1);
  };

  /* ---------- result ---------- */
  if (result) {
    const status = detail?.status ?? result.status;
    const sc = STATUS_COPY[status] ?? { label: status, tone: "muted" as const };
    const pending = ["evaluating", "escalated", "pending_fetch"].includes(status);
    const refundAtto = detail ? (BigInt(detail.deposit.atto) * 8000n) / 10000n : 0n;
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <Stepper step={3} />
        <Card>
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-2xl">{pending ? "Scoring your post" : "Your result"}</h1>
            <Badge tone={sc.tone}>{sc.label}</Badge>
          </div>
          {result.status === "duplicate_rejected" && (
            <Notice tone="red" title="Too similar to another post" className="mt-4">
              No judge ran and no $RLO was used. Try writing it from your own angle.
            </Notice>
          )}
          {result.status === "rate_limited" && (
            <Notice tone="amber" title="Daily limit reached" className="mt-4">
              The limit is 2 posts a day and 7 a week. You can submit this link again tomorrow at no extra cost.
            </Notice>
          )}
          {pending && (
            <p className="mt-4 flex items-center gap-3 text-sm text-muted">
              <Spinner className="text-ink" />
              {status === "escalated" ? "The first three judges disagreed, so two more are scoring it." : "Three AI judges are scoring it separately. This usually takes under 20 seconds."}
            </p>
          )}
          {detail && !pending && (
            <div className="mt-6 space-y-6">
              <ScoreExplainer ex={detail.explainer} evaluations={detail.modelEvaluations} />
              {detail.deposit.atto !== "0" && detail.deposit.status === "refunded" && (
                <Notice tone="teal" title={`${rlo(refundAtto)} returned to your wallet`}>
                  You deposited {rlo(detail.deposit.atto)}. The post passed all four gates, so 80% came back. The other 20% pays for the AI judges.
                </Notice>
              )}
              {detail.deposit.atto !== "0" && detail.deposit.status === "slashed" && (
                <Notice tone="red" title={`Deposit of ${rlo(detail.deposit.atto)} kept`}>
                  The post failed a gate. Half the deposit was burned and half went to the appeal pool. You can appeal from your Passport within 48 hours.
                </Notice>
              )}
              {detail.deposit.usedFreeVoucher && <p className="text-sm text-muted">This used your free submission, so no $RLO was charged.</p>}
              {detail.deposit.feeAtto && detail.deposit.feeAtto !== "0" && (
                <p className="text-sm text-muted">
                  The {rlo(detail.deposit.feeAtto)} fee was paid {detail.deposit.feeTx ? "from your wallet" : "from your balance"}. It is not refunded.
                  {detail.deposit.feeTx && explorerUrl(w.config?.chain?.chainId, "tx", detail.deposit.feeTx) && (
                    <>
                      {" "}
                      <a className="underline" href={explorerUrl(w.config?.chain?.chainId, "tx", detail.deposit.feeTx)!} target="_blank" rel="noreferrer">
                        See the transaction
                      </a>
                      .
                    </>
                  )}
                </p>
              )}
            </div>
          )}
        </Card>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/passport">Open Passport</ButtonLink>
          <Button variant="secondary" onClick={reset}>
            Submit another post
          </Button>
        </div>
      </div>
    );
  }

  /* ---------- wizard ---------- */
  const eligibleCampaigns = (campaigns.data ?? []).filter((c) => c.status === "active");
  const tier = w.me?.tier ?? 0;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 data-fx="title" className="text-4xl sm:text-5xl">Submit a post</h1>
        <p className="mt-2 text-muted">Paste a link to a post you wrote. Checks run first, and no $RLO moves until you confirm.</p>
      </header>
      <Stepper step={step} />

      {step === 1 && (
        <Card className="space-y-6">
          <Field
            label="Link to your post"
            hint={
              platform ? (
                myHandle ? (
                  <>
                    {PLATFORM_NAME[platform]} post. Your linked account is <b className="text-ink">@{myHandle}</b>.
                  </>
                ) : (
                  <span className="text-amber">
                    {PLATFORM_NAME[platform]} post, but you have not linked a {PLATFORM_NAME[platform]} account yet.{" "}
                    <Link href="/passport#accounts" className="font-semibold underline">
                      Link it
                    </Link>
                  </span>
                )
              ) : detected === "profile" ? (
                <span className="text-amber">That is an X link, but not to a post. Open the post and copy its link: x.com/yourname/status/…</span>
              ) : detected === "other" ? (
                <span className="text-amber">RialFi takes posts from X only. Paste a link like x.com/yourname/status/…</span>
              ) : (
                "A post on X. It is read from the link you paste: RialFi never uses the X API or asks you to log in to X. Quoting another creator's scored post also counts as smart engagement for them."
              )
            }
          >
            <input value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" placeholder="https://x.com/yourname/status/…" className={cx(fieldCls, "h-11")} />
          </Field>
          <Field label="Campaign" hint="Optional. Without one, the post is scored as a general post about Rialo.">
            <select value={campaign} onChange={(e) => setCampaign(e.target.value)} className={cx(fieldCls, "h-11")}>
              <option value="">No campaign</option>
              {eligibleCampaigns.map((c) => (
                <option key={c.slug} value={c.slug} disabled={tier < c.minTier}>
                  {c.title}
                  {tier < c.minTier ? ` (opens at ${TIERS[c.minTier]?.name})` : ""}
                </option>
              ))}
            </select>
          </Field>
          {campaign && <BriefCheck slug={campaign} text={demo ? demoText : null} />}
          {demo && (
            <div className="space-y-3 rounded-[var(--radius-control)] border border-dashed border-amber/50 p-4">
              <div>
                <div className="text-sm font-semibold text-amber">Demo mode: type the post text</div>
                <p className="mt-0.5 text-xs text-muted">This server cannot reach social networks, so paste the post text here. In production it is read from the link.</p>
              </div>
              <textarea value={demoText} onChange={(e) => setDemoText(e.target.value)} rows={5} placeholder="Post text. Remember to mention @RialoHQ." className={cx(fieldCls, "py-2.5 text-sm")} />
              <input value={demoMedia} onChange={(e) => setDemoMedia(e.target.value)} placeholder="Describe an attached image or diagram (optional)" className={cx(fieldCls, "h-10 text-sm")} />
              <input value={demoQuotes} onChange={(e) => setDemoQuotes(e.target.value)} placeholder="Link of a scored X post this one quotes (optional)" className={cx(fieldCls, "h-10 text-sm")} />
            </div>
          )}
          {err && <Notice tone="red">{err}</Notice>}
          <Button size="lg" className="w-full" onClick={runPreflight} loading={busy === "preflight"} disabled={!platform || (demo && !demoText.trim())}>
            Run checks
          </Button>
        </Card>
      )}

      {step === 2 && pf && (
        <div className="space-y-6">
          <Card>
            <PanelHead title="Checks">Nothing has been charged.</PanelHead>
            <ul data-fx="seq" className="mt-4 space-y-2.5">
              {pf.checks.map((c) => (
                <li key={c.key} className="flex items-start gap-3 text-sm">
                  <span className={cx("mt-px w-4 shrink-0 text-center font-bold", c.ok ? "text-teal" : "text-red")} aria-label={c.ok ? "passed" : "failed"}>
                    {c.ok ? "✓" : "✕"}
                  </span>
                  <span>
                    {c.label}
                    {c.detail && <span className="block text-xs text-muted">{c.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
            {pf.warnings.length > 0 && (
              <div className="mt-5 space-y-2">
                {pf.warnings.map((x) => (
                  <Notice key={x} tone="amber">
                    {x}
                  </Notice>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <PanelHead title="The post">by @{pf.preview.author}</PanelHead>
            <blockquote className="mt-4 line-clamp-6 whitespace-pre-line border-l-2 border-line-strong pl-4 text-[15px] leading-relaxed">{pf.preview.text}</blockquote>
            <p className="mt-3 text-xs text-muted">
              {pf.preview.media.length} {pf.preview.media.length === 1 ? "image" : "images"}, <span className="tabular-nums">{pf.preview.engagement.likes}</span> likes, <span className="tabular-nums">{pf.preview.engagement.reposts}</span> reposts, <span className="tabular-nums">{pf.preview.engagement.replies}</span> replies
            </p>
          </Card>

          <Card>
            <PanelHead title="If you submit" />
            <div data-fx="cols" className="mt-4 grid grid-cols-3 gap-4">
              <Metric label="Posts today" value={pf.quota.dailyUsed} unit={`of ${pf.quota.dailyMax}`} hint={`${pf.quota.weeklyUsed} of ${pf.quota.weeklyMax} this week`} />
              {pf.eligible ? (
                <Metric label="Fee" value={rlo(pf.feeAtto).replace(" $RLO", "")} unit="$RLO" hint={`${onchain ? "Wallet" : "Balance"} ${rlo(pf.balanceAtto ?? "0")}`} />
              ) : (
                <Metric label="Fee" value="Nothing" text hint={`${onchain ? "Wallet" : "Balance"} ${rlo(pf.balanceAtto ?? "0")}`} />
              )}
              <Metric label="Likely points" value={`${num(pf.estimate.lowPoints)}–${num(pf.estimate.highPoints)}`} hint="If all four gates pass" />
            </div>
            <p className="mt-5 border-t border-line pt-4 text-[13px] text-muted">
              {!pf.eligible
                ? "Nothing is charged for this post."
                : onchain
                  ? `Submitting sends ${rlo(pf.feeAtto)} from your wallet to the RialFi treasury, whether or not the post passes. Over-limit posts and duplicates are recorded for free.`
                  : `Submitting takes ${rlo(pf.feeAtto)} from your balance, whether or not the post passes. Over-limit posts and duplicates are recorded for free.`}
            </p>
          </Card>

          {!pf.eligible && pf.blockReason && (
            <Notice tone="red" title="This post cannot be submitted yet">
              {blockText(pf)}.{" "}
              {FIX_LINK[pf.blockReason] && (
                <Link className="font-semibold underline" href={FIX_LINK[pf.blockReason]!.href}>
                  {FIX_LINK[pf.blockReason]!.label}
                </Link>
              )}
            </Notice>
          )}
          <div className="flex gap-3">
            <Button variant="secondary" size="lg" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button className="flex-1" size="lg" onClick={() => setStep(3)} disabled={!pf.eligible && !["quota", "duplicate"].includes(pf.blockReason ?? "")}>
              Continue
            </Button>
          </div>
        </div>
      )}

      {step === 3 && pf && (
        <Card className="space-y-6">
          <PanelHead title="Confirm" />
          <dl data-fx="rows" className="divide-y divide-line text-sm">
            {[
              ["Platform", PLATFORM_NAME[pf.platform]],
              ["Campaign", eligibleCampaigns.find((c) => c.slug === campaign)?.title ?? "None"],
              ["Fee", pf.eligible ? rlo(pf.feeAtto) : "Nothing"],
              [onchain ? "Wallet after" : "Balance after", rlo(BigInt(pf.balanceAtto ?? "0") - (pf.eligible ? BigInt(pf.feeAtto) : 0n))],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-2.5">
                <dt className="text-muted">{k}</dt>
                <dd className={cx("text-right", /\$RLO/.test(v ?? "") && "num")}>{v}</dd>
              </div>
            ))}
          </dl>
          {!pf.eligible && (
            <Notice tone="amber">
              {pf.blockReason === "quota" ? "You are over today's limit. The post will be recorded as over the limit, nothing is charged, and you can submit it again tomorrow." : "The post will be rejected as a duplicate before any judge runs or any $RLO is used."}
            </Notice>
          )}
          {onchain && pf.eligible && pf.payment && (
            <p className="text-[13px] text-muted">
              Your wallet asks you to confirm one $RLO transfer on {chainName(pf.payment.chainId)}. Gas is paid in {chainName(pf.payment.chainId)} ETH
              {chainFaucet(pf.payment.chainId) && (
                <>
                  {" "}
                  (
                  <a className="underline" href={chainFaucet(pf.payment.chainId)!} target="_blank" rel="noreferrer">
                    get test ETH
                  </a>
                  )
                </>
              )}
              . The fee goes to{" "}
              {explorerUrl(pf.payment.chainId, "address", pf.payment.treasury) ? (
                <a className="num underline" href={explorerUrl(pf.payment.chainId, "address", pf.payment.treasury)!} target="_blank" rel="noreferrer">
                  {pf.payment.treasury.slice(0, 6)}…{pf.payment.treasury.slice(-4)}
                </a>
              ) : (
                <span className="num">{pf.payment.treasury.slice(0, 6)}…{pf.payment.treasury.slice(-4)}</span>
              )}
              .
            </p>
          )}
          {err && <Notice tone="red">{err}</Notice>}
          <div className="flex gap-3">
            <Button variant="secondary" size="lg" onClick={() => setStep(2)} disabled={!!busy}>
              Back
            </Button>
            <Button className="flex-1" size="lg" onClick={submit} loading={!!busy}>
              {busy ?? (pf.eligible ? `Pay ${rlo(pf.feeAtto)} and submit` : "Submit")}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

export default function SubmitPage() {
  return (
    <Suspense fallback={null}>
      <SubmitWizard />
    </Suspense>
  );
}

/** The chosen campaign's brief, next to the form. With post text to read, the must-mention handles are ticked as they appear. */
function BriefCheck({ slug, text }: { slug: string; text: string | null }) {
  const { data } = useApi<{ title: string; keyPoints?: string[]; mustMention?: string[] }>(`/v1/campaigns/${slug}`);
  if (!data || (!data.keyPoints?.length && !data.mustMention?.length)) return null;
  const has = (h: string) => text !== null && text.toLowerCase().includes(h.toLowerCase());
  return (
    <div className="rounded-[var(--radius-control)] border border-line p-4 text-sm">
      <div className="label">What the judges check for this campaign</div>
      {!!data.mustMention?.length && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Must mention">
          {data.mustMention.map((h) => {
            const ok = has(h);
            return (
              <li key={h} className={cx("code flex items-center gap-1.5 rounded-[4px] px-2 py-1 text-[13px]", ok ? "bg-teal-soft text-teal" : "bg-sunken")}>
                <span aria-hidden>{ok ? "✓" : "@"}</span>
                {h.replace(/^@/, "")}
                <span className="sr-only">{text === null ? "must be mentioned" : ok ? "mentioned" : "not mentioned yet"}</span>
              </li>
            );
          })}
        </ul>
      )}
      {!!data.keyPoints?.length && (
        <ul className="mt-3 space-y-1 text-[13px] text-muted">
          {data.keyPoints.map((k) => (
            <li key={k}>{k}</li>
          ))}
        </ul>
      )}
      <Link href={`/campaigns/${slug}`} className="mt-3 inline-block text-[13px] font-medium underline decoration-line-strong underline-offset-4 hover:decoration-ink">
        Full brief
      </Link>
    </div>
  );
}
