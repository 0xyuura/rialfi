"use client";

import { useState } from "react";
import { SMART_ENGAGEMENT, TIERS } from "@rialfi/core/client";
import { api, type EngagementRow, type MyEngagements } from "@/lib/api";
import { useWallet } from "@/lib/wallet";
import { useApi } from "@/lib/use-api";
import { clip, num, pct, shortAddr } from "@/lib/format";
import { NumberTicker } from "./fx";
import { Button, Card, Notice, PanelHead, cx, fieldCls } from "./ui";

const tierName = (t: number) => TIERS[t]?.name ?? `Tier ${t}`;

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

export function SmartEngagement() {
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
