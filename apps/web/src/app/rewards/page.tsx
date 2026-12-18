"use client";

import { useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { AccessGateAbi, RLO_BALANCE, ReputationPassportAbi, SCORING, TIERS } from "@rialfi/core/client";
import { api, mediaSrc, snapshotProof } from "@/lib/api";
import { chainFaucet, chainName, explorerUrl, useWallet } from "@/lib/wallet";
import { openWalletDialog } from "@/lib/dialogs";
import { useApi } from "@/lib/use-api";
import { dateShort, num, rlo, shortAddr, weight } from "@/lib/format";
import { nextTierSentence } from "@/components/tier";
import { CheckInCard } from "@/components/checkin";
import { Avatar, NumberTicker } from "@/components/fx";
import { Button, Card, Notice, PanelHead, ProgressBar, Skeleton, Spinner, cx } from "@/components/ui";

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
  const final = me.finalSnapshot;
  const canMint = onchain && Boolean(final) && (final?.tier ?? 0) > 0;

  const mint = async () => {
    if (!final || !w.config?.chain) return;
    setBusy(true);
    setMsg(null);
    try {
      const p = await snapshotProof(final.merkleRoot, w.address!);
      await w.write({ address: w.config.chain.ReputationPassport as Address, abi: ReputationPassportAbi, functionName: "mintOrSyncPassport", args: [p.merkleRoot, p.leaf, p.proof] });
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
          Read from the newest final standings snapshot: published at a {SCORING.snapshotHours}-hour sync, final after its {SCORING.challengeHours}-hour challenge window. The Passport cannot be
          transferred.
        </p>
        {canMint && (
          <Button onClick={mint} loading={busy} variant="secondary" size="sm">
            Update Passport on chain (snapshot of {dateShort(final!.asOf)})
          </Button>
        )}
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      </div>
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
        if (chk.data?.needsProof) {
          // A mindshare floor is proven with the creator's leaf in the newest final snapshot.
          const p = await snapshotProof("latest", w.address!);
          txHash = await w.write({ address: w.config.chain.AccessGate as Address, abi: AccessGateAbi, functionName: "claimAccessSpotWithProof", args: [BigInt(g.gate_id), p.merkleRoot, p.leaf, p.proof] });
        } else {
          txHash = await w.write({ address: w.config.chain.AccessGate as Address, abi: AccessGateAbi, functionName: "claimAccessSpot", args: [BigInt(g.gate_id)] });
        }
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

export default function Rewards() {
  const w = useWallet();
  const gates = useApi<Gate[]>("/v1/gates");
  if (!w.ready) return null;
  const onchain = w.config?.rloMode === "onchain";
  if (!w.address)
    return (
      <div className="grid gap-12 py-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:py-12">
        <div className="max-w-xl">
          <h1 data-fx="title" className="text-4xl sm:text-[52px] sm:leading-[1.02]">Rewards</h1>
          <p className="mt-4 leading-relaxed text-muted">
            Your $RLO, the daily check-in and the partner access your rank opens. {onchain ? `$RLO is a token on ${chainName(w.config?.chain?.chainId)}, held in your own wallet.` : "$RLO is a balance kept by RialFi for your wallet."}
          </p>
          <Button className="mt-8" size="lg" arrow onClick={() => openWalletDialog()}>
            Connect wallet
          </Button>
        </div>
        <ol data-fx="rows" className="border-t border-ink text-sm">
          {(
            [
              ["Sign in with X", "Once per X account and once per wallet.", `+${rlo(RLO_BALANCE.welcomeGrant)}`],
              ["Daily check-in", "One free signature a day, for creators signed in with X.", `${RLO_BALANCE.checkinRewardMin} to ${RLO_BALANCE.checkinRewardMax} $RLO`],
              ["Submit a post", "Paid when you submit from a campaign page, pass or fail.", `−${rlo(RLO_BALANCE.submitFee)}`],
              ["Partner access", "Spots partners open by tier. Claimed here, no payment per post.", "By tier"],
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
  if (!w.me) return <Skeleton className="h-96" />;
  return (
    <div className="space-y-8">
      <header>
        <h1 data-fx="title" className="text-4xl sm:text-[52px] sm:leading-[1.02]">Rewards</h1>
        <p className="mt-2 text-muted">Check in, follow your $RLO and claim the access your tier opens.</p>
      </header>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="min-w-0 space-y-6">
          <CheckInCard status={w.me.checkin} onDone={() => void w.refreshMe()} />
          <RloPanel />
        </div>
        <div className="min-w-0 space-y-6">
          <Card>
            <PanelHead title="Partner access" id="access">Partners open these to Passport holders by tier. No forms, no payment per post.</PanelHead>
            <ul data-fx="rows" className="mt-5 divide-y divide-line">{gates.data ? gates.data.map((g) => <GateRow key={g.gate_id} g={g} />) : <Skeleton className="h-24" />}</ul>
          </Card>
          <PassportCard />
        </div>
      </div>
    </div>
  );
}
