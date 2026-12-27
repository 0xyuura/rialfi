import { clamp, median } from "./scoring";
import { parseStatusUrl } from "./post-rules";

export type RatedPost = {
  creator: string;
  source: string;
  text: string;
  topic: string;
  language: string;
  split: "train" | "holdout";
  prediction: number;
  ratings: { reviewer: string; score: number }[];
};

const mean = (xs: number[]) => (xs.length ? Number((xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2)) : null);
const valid = (x: number) => Number.isFinite(x) && x >= 0 && x <= 100;

// Offline only. Never writes coefficients or enables payouts. A failed gate stays at zero.
export function calibrationReport(input: RatedPost[]) {
  const sources = new Set<string>(),
    texts = new Set<string>(),
    splits = new Map<string, string>();
  const rows = input.map((r, i) => {
    const fail = () => {
      throw new Error("Invalid, repeated or leaking calibration row " + (i + 1));
    };
    const source = parseStatusUrl(r.source);
    const creator = r.creator.trim().toLowerCase();
    const normalized = r.text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/https?:\/\/\S+|[@#]\w+/g, "")
      .replace(/[^\p{L}\p{N}]/gu, "");
    if (
      !source ||
      sources.has(source.id) ||
      !normalized ||
      texts.has(normalized) ||
      !creator ||
      !valid(r.prediction) ||
      !r.topic.trim() ||
      !r.language.trim() ||
      !["train", "holdout"].includes(r.split)
    )
      return fail();
    for (const key of ["creator:" + creator, "handle:" + source.handle]) {
      if (splits.has(key) && splits.get(key) !== r.split) fail();
      splits.set(key, r.split);
    }
    const reviewers = new Set(r.ratings.map((x) => x.reviewer.trim().toLowerCase()));
    if (reviewers.size < 2 || reviewers.size !== r.ratings.length || reviewers.has("") || !r.ratings.every((x) => valid(x.score)))
      fail();
    sources.add(source.id);
    texts.add(normalized);
    const ratings = r.ratings.map((x) => x.score);
    return { ...r, creator, target: median(ratings), spread: Math.max(...ratings) - Math.min(...ratings) };
  });
  const train = rows.filter((r) => r.split === "train");
  const holdout = rows.filter((r) => r.split === "holdout");
  const fit = train.filter((r) => r.prediction > 0 && r.target > 0);
  const offset = fit.length ? clamp(median(fit.map((r) => r.target - r.prediction)), -10, 10) : 0;
  const corrected = (x: number) => (x === 0 ? 0 : clamp(x + offset, 1, 100));
  function metrics(group: typeof rows) {
    return {
      samples: group.length,
      creators: new Set(group.map((r) => r.creator)).size,
      meanAbsoluteError: mean(group.map((r) => Math.abs(r.prediction - r.target))),
      candidateError: mean(group.map((r) => Math.abs(corrected(r.prediction) - r.target))),
      falsePasses: group.filter((r) => r.prediction > 0 && r.target === 0).length,
      falseRejects: group.filter((r) => r.prediction === 0 && r.target > 0).length,
      reviewerSpread: mean(group.map((r) => r.spread)),
    };
  }
  const baseline = metrics(train),
    validation = metrics(holdout);
  const groups = (key: "topic" | "language") =>
    [...new Set(rows.map((r) => r[key]))].sort().map((value) => ({ value, ...metrics(holdout.filter((r) => r[key] === value)) }));
  const byTopic = groups("topic"),
    byLanguage = groups("language");
  const blockers: string[] = [];
  if (fit.length < 30 || baseline.creators < 10 || holdout.length < 20 || validation.creators < 10)
    blockers.push("insufficient_samples");
  if (![train, holdout].every((part) => part.some((r) => r.target === 0) && part.some((r) => r.target > 0)))
    blockers.push("missing_class");
  if ([...byTopic, ...byLanguage].some((g) => g.samples < 5 || (g.candidateError ?? Infinity) > 12))
    blockers.push("segment_coverage_or_error");
  if (validation.falsePasses || validation.falseRejects) blockers.push("gate_mismatch");
  if (
    (validation.candidateError ?? Infinity) > 10 ||
    (validation.candidateError ?? Infinity) > (validation.meanAbsoluteError ?? Infinity)
  )
    blockers.push("holdout_error");
  if (rows.some((r) => r.spread > 20)) blockers.push("reviewer_disagreement");
  return {
    rewardsEnabled: false,
    status: blockers.length ? "blocked" : "manual_review",
    blockers,
    candidateOffset: fit.length ? offset : null,
    train: baseline,
    holdout: validation,
    byTopic,
    byLanguage,
  };
}
