"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { RLO_BALANCE, RloTokenAbi, SCORING, type PostNeeds, type RuleResult } from "@rialfi/core/client";
import { api, ApiErr, type SubmissionDetail } from "@/lib/api";
import { chainFaucet, chainName, explorerUrl, useWallet, walletError } from "@/lib/wallet";
import { openWalletDialog } from "@/lib/dialogs";
import { PLATFORM_NAME, STATUS_COPY, num, rlo } from "@/lib/format";
import { ScoreExplainer } from "./explainer";
import { ConnectXModal } from "./connect-x";
import { needsSummary } from "./post-needs";
import { Badge, Button, ButtonLink, Card, Field, Metric, Notice, PanelHead, Spinner, cx, fieldCls } from "./ui";

interface Preflight {
  eligible: boolean;
  blockReason: string | null;
  duplicateSimilarity: number;
  /** The flat submission fee, and the balance it comes from (the wallet's $RLO on chain). */
  feeAtto: string;
  balanceAtto: string | null;
  warnings: string[];
  checks: Array<{ key: string; label: string; ok: boolean; detail?: string }>;
  /** Every post rule with its result: the campaign's needs, then the house rules. */
  rules?: RuleResult[];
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
      return (c?.detail ?? "Too close to a prior submission.") + " The limit is 88%. Add your own explanation.";
    case "quota":
      return `You reached the limit: ${pf.quota.dailyUsed} of ${pf.quota.dailyMax} today, ${pf.quota.weeklyUsed} of ${pf.quota.weeklyMax} this week`;
    case "balance":
      return `Your $RLO balance does not cover the fee (${c?.detail ?? "balance too low"})`;
    case "fresh":
      return "The post is older than 14 days";
    case "mention":
      return "The post does not mention @RialoHQ";
    case "needs":
      return "The post misses something the campaign asks for";
    case "house":
      return "The post breaks a house rule";
    default:
      return c?.detail ?? c?.label ?? "A check did not pass";
  }
}

const FIX_LINK: Record<string, { href: string; label: string }> = {
  owner: { href: "/profile#accounts", label: "Sign in with X on your profile" },
  campaign: { href: "/campaigns", label: "Choose another campaign" },
  tier: { href: "/campaigns", label: "See beginner campaigns" },
  balance: { href: "/rewards#rlo", label: "See your $RLO" },
};

export interface SubmitCampaign {
  slug: string;
  title: string;
  mustMention?: string[];
  postNeeds?: PostNeeds;
}

/** Submitting a post, on the campaign page: paste the link, run the free checks, then confirm and pay. */
export function SubmitFlow({ campaign: target }: { campaign: SubmitCampaign }) {
  const w = useWallet();
  const onchain = w.config?.rloMode === "onchain";
  const campaign = target.slug;
  const [xOpen, setXOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [url, setUrl] = useState("");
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
  if (!result && (!w.config || w.config.panelMode === "unavailable")) return <Notice tone="amber">{w.config ? "AI scoring is paused. You can check your draft or share a project in Contributions." : "Checking scoring availability…"}</Notice>;
  if (!w.address)
    return (
      <Card className="max-w-3xl">
        <PanelHead title="Submit your post">Link X and a wallet to submit a paid post. You can contribute a project with X alone.</PanelHead>
        <ul className="mt-4 space-y-2 text-sm text-muted">
          <li>
            {onchain
              ? `Signing in with X sends ${rlo(RLO_BALANCE.welcomeGrant)} to your wallet on ${chainName(w.config?.chain?.chainId)}.`
              : `Signing in with X adds ${rlo(RLO_BALANCE.welcomeGrant)} to your balance.`}
          </li>
          <li>Each post costs {rlo(RLO_BALANCE.submitFee)}. Checks run first, so duplicates and posts over the limit of {SCORING.quotas.dailyMax} a day cost nothing.</li>
          <li>The panel scores your post and explains the result.</li>
        </ul>
        <Button className="mt-6" arrow onClick={() => openWalletDialog()}>
          Connect wallet
        </Button>
      </Card>
    );
  const xSigned = w.me?.identities.some((i) => i.platform === "x_manual" && i.via_x);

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
          const refreshed = await api<Preflight>("/v1/submissions/preflight", { body });
          if (!refreshed.eligible || refreshed.feeAtto !== pf.feeAtto || refreshed.payment?.treasury !== pf.payment.treasury || refreshed.payment?.token !== pf.payment.token || refreshed.payment?.chainId !== pf.payment.chainId || refreshed.preview.text !== pf.preview.text) {
            setPf(refreshed);
            setStep(2);
            throw new Error("The checks or post changed. Review the updated result before paying.");
          }
          const panel = await api<{panelMode:string}>("/v1/config",{auth:false});
          if (panel.panelMode !== "live") throw new Error("Live AI scoring is not available. No transfer was requested.");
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
      <div className="max-w-3xl space-y-6">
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
              {status === "escalated" ? "The first three judges disagreed, so two more are scoring it." : "Your post is being evaluated. You can also check its status from your profile."}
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
                  The post failed a gate. Half the deposit was burned and half went to the appeal pool. You can appeal it under Your posts on your profile within 48 hours.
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
          <ButtonLink href="/profile#posts">See your posts</ButtonLink>
          <Button variant="secondary" onClick={reset}>
            Submit another post
          </Button>
        </div>
      </div>
    );
  }

  /* ---------- wizard ---------- */
  return (
    <div className="max-w-3xl space-y-6">
      <Stepper step={step} />
      {w.me && !xSigned && (
        <Notice tone="amber" title="Sign in with X first">
          RialFi scores posts from the X account you signed in with.{" "}
          <button onClick={() => setXOpen(true)} className="font-semibold underline">
            Sign in with X
          </button>
        </Notice>
      )}
      <ConnectXModal open={xOpen} onClose={() => setXOpen(false)} />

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
                    <button type="button" onClick={() => setXOpen(true)} className="font-semibold underline">
                      Sign in with X
                    </button>
                  </span>
                )
              ) : detected === "profile" ? (
                <span className="text-amber">That is an X link, but not to a post. Open the post and copy its link: x.com/yourname/status/…</span>
              ) : detected === "other" ? (
                <span className="text-amber">RialFi takes posts from X only. Paste a link like x.com/yourname/status/…</span>
              ) : (
                "A post on X from the account you signed in with. Quoting another creator's scored post also counts as smart engagement for them."
              )
            }
          >
            <input value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" placeholder="https://x.com/yourname/status/…" className={cx(fieldCls, "h-11")} />
          </Field>
          {target.postNeeds ? (
            <p className="text-[13px] text-muted">
              The post needs <b className="font-medium text-ink">{needsSummary(target.postNeeds)}</b>, no em dashes and none of the house rules broken, and it must be under 14 days old. Check the draft on the Brief tab first.
            </p>
          ) : (
            !!target.mustMention?.length && (
              <p className="text-[13px] text-muted">
                The post must mention <b className="text-ink">{target.mustMention.join(", ")}</b> and be under 14 days old.
              </p>
            )
          )}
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
                    {!c.ok && (c.key === "needs" || c.key === "house") && pf.rules ? (
                      <ul className="mt-1 space-y-1">
                        {pf.rules
                          .filter((r) => !r.ok && r.group === (c.key === "needs" ? "needs" : "house"))
                          .map((r) => (
                            <li key={r.key} className="text-xs text-muted">
                              <span className="text-ink">{r.label}</span>
                              {r.detail && <>: {r.detail}</>}
                            </li>
                          ))}
                      </ul>
                    ) : (
                      c.detail && <span className="block text-xs text-muted">{c.detail}</span>
                    )}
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
              {pf.preview.media.length} {pf.preview.media.length === 1 ? "image" : "images"}, <span className="num">{pf.preview.engagement.likes}</span> likes, <span className="num">{pf.preview.engagement.reposts}</span> reposts, <span className="num">{pf.preview.engagement.replies}</span> replies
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

          {!pf.eligible && (pf.blockReason === "needs" || pf.blockReason === "house") && (
            <Notice tone="red" title="Your post needs a change">
              Fix what is marked above, post the corrected version on X and paste its link. Nothing was charged.
            </Notice>
          )}
          {!pf.eligible && pf.blockReason && pf.blockReason !== "needs" && pf.blockReason !== "house" && (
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
              ["Campaign", target.title],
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
