"use client";

import { useState } from "react";
import { SCORING } from "@rialfi/core/client";
import type { Explainer, SubmissionDetail } from "@/lib/api";
import { ProgressBar, cx } from "./ui";
import { NumberTicker } from "./fx";
import { num, weight } from "@/lib/format";

/** Gate verdicts: 2 strong, 1 ok, 0 fail. The light reports the verdict; the word says it again for colour-blind readers. */
const VERDICT: Record<number, { dot: string; word: string; text: string }> = {
  2: { dot: "bg-teal", word: "Strong", text: "text-teal" },
  1: { dot: "bg-amber", word: "OK", text: "text-amber" },
  0: { dot: "bg-red", word: "Fail", text: "text-red" },
};
const DIM_WEIGHT: Record<string, number> = SCORING.qualWeights;

/** "Why this score?" (blueprint §1.4): 4 gate lights, 3 quality bars, up to 3 concrete tips. */
export function ScoreExplainer({ ex, evaluations }: { ex: Explainer; evaluations?: SubmissionDetail["modelEvaluations"] }) {
  const practice=evaluations?.some(e=>e.modelId.startsWith("heuristic-"));
  const [showModels, setShowModels] = useState(false);
  return (
    <div className="space-y-6">
      <div>
        <div className="text-sm text-muted">Why this score</div>
        <h3 className="mt-0.5 text-xl">{ex.headline}</h3>
        <p className="mt-1.5 text-sm text-muted">{ex.summary}</p>
      </div>

      {ex.gates.length > 0 && (
        <section aria-label="The 4 gates">
          <h4 className="text-sm">The 4 gates</h4>
          <p className="text-xs text-muted">A post needs all four. One fail means zero points.</p>
          <ul data-fx="seq" className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {ex.gates.map((g) => {
              const v = VERDICT[g.score] ?? VERDICT[0]!;
              return (
                <li key={g.key} className="flex gap-2.5">
                  <span className={cx("mt-[7px] size-2 shrink-0 rounded-full", v.dot)} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-semibold">{g.label}</span>
                      <span className={cx("shrink-0 text-xs font-semibold", v.text)}>{v.word}</span>
                    </div>
                    {g.reason && <p className="mt-0.5 text-[13px] text-muted">{g.reason}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {ex.quality.length > 0 && (
        <section aria-label="Quality">
          <h4 className="text-sm">Quality, out of 5</h4>
          <div data-fx="rows" className="mt-3 space-y-3">
            {ex.quality.map((q) => (
              <div key={q.key}>
                <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                  <span>
                    {q.label}
                    {DIM_WEIGHT[q.key] !== undefined && <span className="ml-1.5 text-xs text-muted">counts {weight(DIM_WEIGHT[q.key]!)}</span>}
                  </span>
                  <span className="text-[13px]">
                    {q.word && <span className="mr-1.5 font-medium">{q.word}</span>}
                    <span className="num text-muted">{num(q.score, 1)}</span>
                  </span>
                </div>
                <ProgressBar value={(q.score / q.max) * 100} tone={q.score >= 3.5 ? "teal" : q.score >= 2 ? "amber" : "red"} label={q.label} />
              </div>
            ))}
          </div>
        </section>
      )}

      {ex.points && ex.points.total > 0 && <PointsSplit points={ex.points} engagementWord={ex.engagement?.word} />}

      {ex.tips.length > 0 && (
        <section className="border-l-2 border-ink pl-4">
          <h4 className="text-sm">For your next post</h4>
          <ul className="mt-1.5 space-y-1 text-sm text-ink/85">
            {ex.tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}

      {ex.panel && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          <span>{practice ? "Practice score from local rules" : ex.panel.escalated ? `Scored by ${ex.panel.models} AI judges after the first three disagreed` : `Scored by ${ex.panel.models} AI judges, median taken`}</span>
          {evaluations && evaluations.length > 0 && (
            <button className="font-medium underline decoration-line-strong underline-offset-4 hover:decoration-ink" onClick={() => setShowModels((s) => !s)} aria-expanded={showModels}>
              {showModels ? "Hide each judge's scores" : "Show each judge's scores"}
            </button>
          )}
        </div>
      )}
      {showModels && evaluations && (
        <div className="overflow-x-auto rounded-[var(--radius-control)] border border-line">
          <table className="w-full text-left text-xs">
            <thead className="bg-sunken text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Judge</th>
                <th className="px-3 py-2 font-medium">Gates (0–2)</th>
                <th className="px-3 py-2 text-right font-medium">Depth</th>
                <th className="px-3 py-2 text-right font-medium">Accuracy</th>
                <th className="px-3 py-2 text-right font-medium">Media</th>
              </tr>
            </thead>
            <tbody>
              {evaluations.map((e) => (
                <tr key={`${e.round}-${e.modelId}`} className="border-t border-line">
                  <td className="px-3 py-2">
                    <span className="num">{e.modelId}</span>
                    {e.round > 1 && <span className="ml-1.5 text-muted">round {e.round}</span>}
                  </td>
                  <td className="num px-3 py-2">{e.scores.gates.join(" ")}</td>
                  <td className="num px-3 py-2 text-right">{num(e.scores.ep, 1)}</td>
                  <td className="num px-3 py-2 text-right">{num(e.scores.tq, 1)}</td>
                  <td className="num px-3 py-2 text-right">{num(e.scores.me, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Where a post's points came from. Quality is judged once; engagement can be refreshed once, 72 hours after posting. */
function PointsSplit({ points, engagementWord }: { points: NonNullable<Explainer["points"]>; engagementWord?: string }) {
  const qPct = (points.quality / points.total) * 100;
  return (
    <section aria-label="Where the points came from">
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="text-sm">Where the points came from</h4>
        <NumberTicker value={points.total} format={(n) => num(n, 1)} className="text-sm font-semibold" />
      </div>
      <div data-fx="bar" className="mt-2.5 flex h-2 overflow-hidden rounded-[2px] bg-sunken" aria-hidden>
        <div className="bg-ink" style={{ width: `${qPct}%` }} />
        <div className="bg-cobalt" style={{ width: `${100 - qPct}%` }} />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="label flex items-center gap-1.5">
            <span className="size-2 rounded-[2px] bg-ink" aria-hidden /> Quality
          </dt>
          <dd className="num mt-1 text-lg font-semibold">{num(points.quality, 1)}</dd>
          <dd className="text-[13px] text-muted">Judged once by the panel. Fixed.</dd>
        </div>
        <div>
          <dt className="label flex items-center gap-1.5">
            <span className="size-2 rounded-[2px] bg-cobalt" aria-hidden /> Engagement
          </dt>
          <dd className="num mt-1 text-lg font-semibold">
            {num(points.engagement, 1)}
            {engagementWord && <span className="ml-2 text-[13px] font-medium text-muted">{engagementWord}</span>}
          </dd>
          <dd className="text-[13px] text-muted">Can be refreshed once, from 72 hours after posting until 7 days after scoring.</dd>
        </div>
      </dl>
      {points.walletBoost !== undefined && points.walletBoost > 1 && (
        <p className="mt-3 border-t border-line pt-3 text-[13px] text-muted">
          Includes the wallet boost: <span className="num font-medium text-ink">{num(points.base ?? points.total / points.walletBoost, 1)}</span> points from the panel ×{" "}
          <span className="num font-medium text-ink">{points.walletBoost.toFixed(2)}</span> from the wallet&apos;s on-chain reputation.
        </p>
      )}
    </section>
  );
}
