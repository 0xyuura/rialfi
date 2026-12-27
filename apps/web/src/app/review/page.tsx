"use client";

import { useState, type FormEvent } from "react";
import { parseStatusUrl } from "@rialfi/core/client";
import { Button, Card, Field, Notice, fieldCls } from "@/components/ui";

const topics: Record<string, string> = {
  "meet-rex": "REX: private inputs, public proof",
  "web-calls-without-oracles": "Web calls: contracts that read the internet",
  "supermodularity-explained": "1 + 1 = 3: explain supermodularity",
  "project-1337-explained": "Project 1337: market data onchain in real time",
  "stake-for-service": "Stake-for-Service: let yield pay the gas",
  "prediction-market-truth": "Who settles the market? Prediction markets on Rialo",
  "reactive-rwa": "Design an RWA that reacts on its own",
  "reactive-tx-builder": "Automate something with reactive transactions",
  "scale-agent-contracts": "SCALE: hire an AI agent with a contract",
  "gauss-reconfiguration": "Gauss: change the validators without stopping the chain",
};
type Sample = {
  creator: string;
  source: string;
  topic: string;
  text: string;
  language: string;
  split: "train" | "holdout";
  media: boolean;
  quoting: boolean;
};

function parse(raw: unknown): Sample {
  if (!raw || typeof raw !== "object") throw Error("Expected a sample.");
  const r = raw as Record<string, unknown>;
  const read = (key: string) => (typeof r[key] === "string" ? (r[key] as string).trim() : "");
  const text = read("text"),
    topic = read("topic"),
    language = read("language").toLowerCase(),
    creator = read("creator").toLowerCase();
  const link = parseStatusUrl(read("source"));
  if (
    !link ||
    !text ||
    text.length > 8000 ||
    !Object.hasOwn(topics, topic) ||
    !/^[a-z]{2,3}$/.test(language) ||
    !/^[a-z0-9_-]{1,60}$/.test(creator) ||
    (r.split !== "train" && r.split !== "holdout") ||
    typeof r.media !== "boolean" ||
    typeof r.quoting !== "boolean" ||
    "ratings" in r
  )
    throw Error("Use an unrated batch with valid X links, creator codes, languages and campaign topics.");
  return {
    creator,
    source: "https://x.com/" + link.handle + "/status/" + link.id,
    topic,
    text,
    language,
    split: r.split,
    media: r.media,
    quoting: r.quoting,
  };
}

function validate(rows: Sample[]) {
  const ids = new Set<string>(),
    groups = new Map<string, string>();
  if (!rows.length || rows.length > 500) throw Error("Use 1 to 500 samples.");
  for (const r of rows) {
    const link = parseStatusUrl(r.source)!;
    if (ids.has(link.id)) throw Error("This X post is already in the batch.");
    ids.add(link.id);
    for (const key of ["author:" + link.handle, "code:" + r.creator]) {
      if (groups.has(key) && groups.get(key) !== r.split) throw Error("Keep each creator in one split.");
      groups.set(key, r.split);
    }
  }
  return rows;
}
function save(data: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Review() {
  const [rows, setRows] = useState<Sample[]>([]);
  const [index, setIndex] = useState(0);
  const [scores, setScores] = useState<Record<number, string>>({});
  const [reviewer, setReviewer] = useState("");
  const [error, setError] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const current = rows[index];
  const completed = rows.filter((_, i) => scores[i]?.trim() && /^\d{1,3}$/.test(scores[i]!) && Number(scores[i]) <= 100).length;
  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      values = new FormData(form);
    try {
      const sample = parse({ ...Object.fromEntries(values), media: values.has("media"), quoting: values.has("quoting") });
      setRows(validate([...rows, sample]));
      form.reset();
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function loadBatch(file: File) {
    try {
      if (file.size > 20_000_000) throw Error();
      const raw: unknown = JSON.parse(await file.text());
      if (!Array.isArray(raw)) throw Error();
      const batch = validate(raw.map(parse));
      setRows(batch);
      setIndex(0);
      setScores({});
      setReviewing(true);
      setError("");
    } catch {
      setError("Choose a valid unrated RialFi batch. Check for duplicate posts or authors in both splits.");
    }
  }
  const input = fieldCls + " h-11";
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-3">
        <p className="label">RialFi · Calibration</p>
        <h1 className="text-4xl">Independent review</h1>
        <p className="text-muted">
          Prepare public X posts or score an unrated batch. Use a different reviewer code for each independent assessment. This page
          keeps samples in memory and never sends scores to the leaderboard.
        </p>
      </header>
      {error && <Notice tone="red">{error}</Notice>}
      {!reviewing && (
        <>
          <Card>
            <h2 className="text-xl font-semibold">Review a batch</h2>
            <p className="my-2 text-sm text-muted">
              Open the same unrated JSON file as the other reviewer. Download your ratings before leaving this page.
            </p>
            <input
              aria-label="Open unrated batch"
              type="file"
              accept=".json,application/json"
              className="max-w-full text-sm file:mr-3 file:rounded-md file:bg-sunken file:px-4 file:py-2"
              disabled={rows.length > 0}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void loadBatch(file);
                e.target.value = "";
              }}
            />
          </Card>
          <Card>
            <h2 className="text-xl font-semibold">Prepare samples</h2>
            <p className="mt-2 text-sm text-muted">
              Use the full original text. Reserve different creators for validation. Source links identify authors, so share files only
              with your reviewers.
            </p>
            <form className="mt-5 space-y-4" onSubmit={add}>
              <Field label="Original X post">
                <input className={input} name="source" type="url" required placeholder="https://x.com/author/status/…" />
              </Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Creator code">
                  <input name="creator" className={input} required maxLength={60} placeholder="creator-01" />
                </Field>
                <Field label="Language">
                  <input name="language" className={input} required maxLength={3} placeholder="id or en" />
                </Field>
                <Field label="Sample group">
                  <select name="split" className={input}>
                    <option value="train">Training</option>
                    <option value="holdout">Validation</option>
                  </select>
                </Field>
              </div>
              <Field label="Campaign">
                <select name="topic" className={input}>
                  {Object.entries(topics).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Post text">
                <textarea className={fieldCls + " py-3"} rows={5} required maxLength={8000} name="text" />
              </Field>
              <div className="flex flex-wrap gap-4 text-sm">
                <label>
                  <input type="checkbox" name="media" /> Original media verified
                </label>
                <label>
                  <input type="checkbox" name="quoting" /> Required quote verified
                </label>
              </div>
              <Button type="submit">Add sample</Button>
            </form>
          </Card>
          {rows.length > 0 && (
            <Card>
              <h2 className="font-semibold">Samples · {rows.length}</h2>
              <ul className="mb-4 divide-y divide-line">
                {rows.map((r, i) => (
                  <li key={r.source} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span>
                      {r.creator} · {r.topic} · {r.split} · {r.language}
                    </span>
                    <button className="underline" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => save(rows, "rialfi-batch.json")}>Download unrated batch</Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setReviewing(true);
                    setError("");
                  }}
                >
                  Start review
                </Button>
              </div>
            </Card>
          )}
        </>
      )}
      {reviewing && current && (
        <Card>
          <div className="flex flex-wrap justify-between gap-3 text-sm text-muted">
            <span>
              Post {index + 1} of {rows.length}
            </span>
            <span>{completed} scored</span>
          </div>
          <progress aria-label="Scored posts" className="mt-3 h-1.5 w-full accent-teal" value={completed} max={rows.length} />
          <h2 className="mt-4 text-xl font-semibold">{topics[current.topic]}</h2>
          <blockquote className="my-4 whitespace-pre-wrap break-words rounded-lg bg-sunken p-4">{current.text}</blockquote>
          <p className="text-sm text-muted">
            Media verified · {current.media ? "yes" : "no"} &nbsp; Quote verified · {current.quoting ? "yes" : "no"}
          </p>
          <div className="my-3 flex flex-wrap gap-4 text-sm">
            <a className="underline" href={current.source} target="_blank" rel="noreferrer">
              Check source
            </a>
            <a className="underline" href={"/campaigns/" + current.topic} target="_blank" rel="noreferrer">
              Campaign brief
            </a>
          </div>
          <p className="mb-4 text-sm text-muted">
            Use 0 for a failed requirement, unrelated or copied post. For eligible work, award up to 47 for depth and 53 for accurate
            technical detail. Ignore engagement and follower count.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Reviewer code">
              <input
                className={input}
                value={reviewer}
                maxLength={50}
                onChange={(e) => setReviewer(e.target.value)}
                placeholder="reviewer-a"
              />
            </Field>
            <Field label="Score out of 100">
              <input
                type="number"
                min={0}
                max={100}
                className={input}
                value={scores[index] ?? ""}
                onChange={(e) => setScores({ ...scores, [index]: e.target.value })}
              />
            </Field>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <Button variant="secondary" disabled={!index} onClick={() => setIndex(index - 1)}>
              Previous
            </Button>
            <Button variant="secondary" disabled={index + 1 === rows.length} onClick={() => setIndex(index + 1)}>
              Next
            </Button>
            <Button
              disabled={!reviewer.trim() || completed !== rows.length}
              onClick={() =>
                save(
                  rows.map((r, i) => ({ ...r, ratings: [{ reviewer: reviewer.trim(), score: Number(scores[i]) }] })),
                  "rialfi-ratings.json",
                )
              }
            >
              Download ratings
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
