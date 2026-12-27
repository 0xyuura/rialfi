"use client";

import { useMemo, useState } from "react";
import { HOUSE_RULES, MIN_WORDS, previewDraft, checkPostRules, needsChecklist, wordCount, type PostNeeds as Needs } from "@rialfi/core/client";
import { Card, PanelHead, cx, fieldCls } from "./ui";

type Kind = ReturnType<typeof needsChecklist>[number]["kind"];

/** One colour per kind of need, so a writer can scan the list. */
const KIND: Record<Kind, { name: string; tone: string }> = {
  quote: { name: "Quote", tone: "bg-amber-soft text-amber" },
  mention: { name: "Mention", tone: "bg-cobalt-soft text-cobalt" },
  hashtag: { name: "Hashtag", tone: "bg-amber-soft text-amber" },
  link: { name: "Link", tone: "bg-teal-soft text-teal" },
  media: { name: "Media", tone: "bg-teal-soft text-teal" },
  length: { name: "Length", tone: "bg-sunken text-muted" },
};

function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value).catch(() => undefined);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
      className="shrink-0 rounded-[4px] px-2 py-1 text-xs font-medium text-muted ring-1 ring-inset ring-line-strong transition-colors hover:text-ink"
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}

function Mark({ state }: { state: "ok" | "fail" | "open" }) {
  return (
    <span
      aria-label={state === "ok" ? "met" : state === "fail" ? "missing" : "not checked yet"}
      className={cx(
        "grid size-5 shrink-0 place-items-center rounded-[4px] text-[11px] font-bold",
        state === "ok" ? "bg-teal text-white dark:text-canvas" : state === "fail" ? "bg-red/12 text-red ring-1 ring-inset ring-red/40" : "ring-1 ring-inset ring-line-strong",
      )}
    >
      {state === "ok" ? "✓" : state === "fail" ? "✕" : ""}
    </span>
  );
}

/**
 * "Your post needs": what this campaign asks every post to include, the house rules, and a draft checker that
 * runs the same rules the submit step runs, so a writer finds out before posting, not after paying.
 */
export function PostNeeds({ needs, alsoDo = [], avoid = [], knowledge, topic, example }: { needs: Needs; knowledge?: string; topic?: string; example?: string | null; alsoDo?: string[]; avoid?: string[] }) {
  const [draft, setDraft] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [media, setMedia] = useState(false);
  const estimate = useMemo(
    () => knowledge ? previewDraft({ text: draft, needs, knowledge, topic, example, media, quoting }) : null,
    [draft, needs, knowledge, topic, example, media, quoting],
  );
  const items = needsChecklist(needs);
  const written = draft.trim().length > 0;

  const results = useMemo(
    () => checkPostRules({ text: draft, hasOriginalMedia: media, quotedPostId: quoting ? "draft" : null, quotedAuthor: quoting ? (needs.quoteFrom ?? null) : null }, needs),
    [draft, media, quoting, needs],
  );
  // A quote of one exact post is ticked by hand, as the draft has no post id yet.
  const stateOf = (key: string, kind: Kind): "ok" | "fail" | "open" => {
    if (kind === "quote") return quoting ? "ok" : written ? "fail" : "open";
    if (kind === "media") return media ? "ok" : written ? "fail" : "open";
    if (!written) return "open";
    return results.find((r) => r.key === key)?.ok ? "ok" : "fail";
  };
  const met = items.filter((i) => stateOf(i.key, i.kind) === "ok").length;
  const house = results.filter((r) => r.group === "house");
  const broken = house.filter((r) => !r.ok);
  const words = wordCount(draft);
  const min = needs.minWords ?? MIN_WORDS;

  return (
    <Card>
      <PanelHead title="Your post needs" action={<span className="num text-xs text-muted">{written && (broken.length || met < items.length) ? "Needs revision · " : ""}{met}/{items.length} requirements met</span>}>
        Checked again when you submit. A post that misses one comes back before any fee.
      </PanelHead>

      <ul className="mt-4 space-y-2">
        {items.map((i) => {
          const state = stateOf(i.key, i.kind);
          const manual = i.kind === "quote" || i.kind === "media";
          return (
            <li key={i.key} className={cx("flex items-center gap-3 rounded-[var(--radius-control)] border px-3 py-2.5", state === "fail" ? "border-red/30" : "border-line")}>
              {manual ? (
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                  <input type="checkbox" className="sr-only" checked={i.kind === "quote" ? quoting : media} onChange={(e) => (i.kind === "quote" ? setQuoting : setMedia)(e.target.checked)} />
                  <Mark state={state} />
                  <Row kind={i.kind} label={i.label} value={i.value} />
                </label>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Mark state={state} />
                  <Row kind={i.kind} label={i.kind === "length" ? `At least ${min} words of your own` : i.label} value={i.kind === "length" ? (written ? `${words} so far` : "Links, mentions and hashtags do not count") : i.value} />
                </div>
              )}
              {(i.kind === "mention" || i.kind === "hashtag" || (i.kind === "link" && needs.link !== "any") || (i.kind === "quote" && i.value.startsWith("http"))) && <CopyButton value={i.value} />}
            </li>
          );
        })}
      </ul>
      {items.some((i) => i.kind === "quote" || i.kind === "media") && (
        <p className="mt-2 text-xs text-muted">Tick {items.some((i) => i.kind === "quote") && items.some((i) => i.kind === "media") ? "quote and media" : items.some((i) => i.kind === "quote") ? "the quote" : "media"} yourself; the rest is read from your draft.</p>
      )}
      {!!needs.optional?.length && (
        <div className="mt-4">
          <h3 className="text-sm font-semibold">Optional</h3>
          <p className="text-xs text-muted">Not checked. Leaving these out never sends a post back.</p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {needs.optional.map((x) => (
              <li key={x} className="flex gap-2.5">
                <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-ink/40" aria-hidden />
                {x}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5">
        <label htmlFor="draft-check" className="text-sm font-semibold">
          Check your draft
        </label>
        <p className="text-xs text-muted">{knowledge ? "Free heuristic score as you type. Your draft stays in this browser." : "Paste it before you post. Nothing is sent anywhere."}</p>
        <textarea id="draft-check" maxLength={8000} value={draft} onChange={(e) => setDraft(e.target.value)} rows={6} placeholder="Your post, as you will publish it on X" className={cx(fieldCls, "mt-2 py-2.5 text-sm leading-relaxed")} />
        {estimate && (
          <section aria-label="Heuristic draft score" className="mt-3 rounded-[var(--radius-control)] border border-line bg-sunken/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Heuristic score</h3>
              <output className={cx("num text-xl font-semibold", estimate.passed ? "text-teal" : "text-amber")}>{estimate.score}/100</output>
            </div>
            {estimate.passed ? (
              <div className="mt-3 grid grid-cols-2 gap-3">
                {([["Depth", estimate.depth], ["Technical detail", estimate.technical]] as const).map(([label, value]) => (
                  <div key={label}>
                    <div className="flex flex-wrap justify-between gap-1 text-xs"><span>{label}</span><span className="num">{value}/5</span></div>
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line"><div className="h-full bg-teal" style={{ width: (value * 20) + "%" }} /></div>
                  </div>
                ))}
              </div>
            ) : <p className="mt-1 text-xs font-medium text-amber">Revise to unlock a score.</p>}
            {estimate.notes.map((note) => <p key={note} className="mt-2 text-sm">{note}</p>)}
            <p className="mt-3 text-xs leading-relaxed text-muted">Rule-based text estimate only. No AI, fees, rewards or ranking. Facts, media quality and engagement are not verified.</p>
          </section>
        )}
        {written && (
          <div aria-live="polite" className="mt-3 text-sm">
            {broken.length === 0 && met === items.length ? (
              <p className="font-medium text-teal">Campaign checklist complete.</p>
            ) : (
              <ul className="space-y-1.5">
                {results
                  .filter((r) => !r.ok && !(r.group === "needs" && (r.key === "quote" || r.key === "media")))
                  .map((r) => (
                    <li key={r.key} className="flex gap-2.5">
                      <span className="mt-px w-4 shrink-0 text-center font-bold text-red" aria-hidden>
                        ✕
                      </span>
                      <span>
                        {r.label}
                        {r.detail && <span className="block text-xs text-muted">{r.detail}</span>}
                      </span>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {alsoDo.length > 0 && (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="text-sm font-semibold">Also do</h3>
          <p className="text-xs text-muted">The judges score the post against these.</p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {alsoDo.map((x) => (
              <li key={x} className="flex gap-2.5">
                <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-ink/50" aria-hidden />
                {x}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 border-t border-line pt-5">
        <h3 className="text-sm font-semibold">Avoid</h3>
        <p className="text-xs text-muted">House rules hold on every campaign. Breaking one sends the post back.</p>
        <ul className="mt-2 space-y-1.5 text-sm">
          {avoid.map((x) => (
            <li key={x} className="flex gap-2.5">
              <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-red/70" aria-hidden />
              {x}
            </li>
          ))}
          {HOUSE_RULES.map((r) => {
            const hit = written && broken.some((b) => b.key === r.key);
            return (
              <li key={r.key} className={cx("flex gap-2.5", hit && "text-red")}>
                <span className={cx("mt-[7px] size-1.5 shrink-0 rounded-full", hit ? "bg-red" : "bg-red/70")} aria-hidden />
                {r.avoid}
              </li>
            );
          })}
        </ul>
      </div>

    </Card>
  );
}

function Row({ kind, label, value }: { kind: Kind; label: string; value: string }) {
  return (
    <span className="min-w-0">
      <span className="flex items-center gap-2">
        <span className={cx("rounded-[3px] px-1.5 py-px text-[11px] font-medium", KIND[kind].tone)}>{KIND[kind].name}</span>
        <span className="truncate text-sm font-medium">{label}</span>
      </span>
      <span className={cx("mt-0.5 block truncate text-[13px]", kind === "mention" || kind === "hashtag" || kind === "link" || kind === "quote" ? "code text-ink/85" : "text-muted")}>{value}</span>
    </span>
  );
}

/** One line for the submit step: what the post has to carry, from the same list. */
export function needsSummary(needs: Needs): string {
  const parts = needsChecklist(needs).map((i) =>
    i.kind === "mention" ? i.value : i.kind === "hashtag" ? i.value : i.kind === "link" ? (needs.link === "any" ? "a link to a source" : `a link to ${i.value}`) : i.kind === "media" ? "an image or a video you made" : i.kind === "quote" ? (i.value.startsWith("http") ? "a quote of the campaign post" : `a quote of a post from ${i.value}`) : `${needs.minWords ?? MIN_WORDS}+ words`,
  );
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}
