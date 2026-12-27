import { test, expect } from "vitest";
import { calibrationReport, type RatedPost } from "../src/calibration";

const row = (i: number, split: RatedPost["split"] = "train", prediction = 50, target = 60): RatedPost => ({
  source: "https://x.com/user" + i + "/status/" + (100000 + i),
  creator: "c" + i,
  topic: "meet-rex",
  language: "en",
  text: "sample content " + i,
  split,
  prediction,
  ratings: [
    { reviewer: "a", score: target },
    { reviewer: "b", score: target },
  ],
});
test("no ratings means no estimate or distribution", () => {
  expect(calibrationReport([])).toMatchObject({
    status: "blocked",
    candidateOffset: null,
    rewardsEnabled: false,
    holdout: { candidateError: null },
  });
});
test("learn only from train, evaluate on new creators, keep zeroes", () => {
  const report = calibrationReport([row(1), row(2, "holdout", 40, 20), row(3, "holdout", 0, 0)]);
  expect(report).toMatchObject({ status: "blocked", candidateOffset: 10, holdout: { meanAbsoluteError: 10, candidateError: 15 } });
});
test("no same creator or duplicate content across splits", () => {
  const first = row(1);
  for (const patch of [
    { creator: "C1" },
    { text: first.text + " @RialoHQ" },
    { source: "https://twitter.com/user1/status/100001?s=2" },
    { source: "https://x.com/user1/status/100099" },
  ])
    expect(() => calibrationReport([first, { ...row(2, "holdout"), ...patch }])).toThrow();
});
test("reject repeated reviewers and out of bounds ratings", () => {
  const r = row(1);
  expect(() => calibrationReport([{ ...r, ratings: [r.ratings[0]!, r.ratings[0]!] }])).toThrow();
  expect(() => calibrationReport([row(2, "train", 50, 101)])).toThrow();
});
test("an excellent benchmark cannot release rewards", () => {
  const data = Array.from({ length: 60 }, (_, i) =>
    row(i, i < 35 ? "train" : "holdout", i % 15 === 0 ? 0 : 50, i % 15 === 0 ? 0 : 60),
  );
  expect(calibrationReport(data)).toMatchObject({ status: "manual_review", rewardsEnabled: false });
  data[45]!.prediction = 35;
  expect(calibrationReport(data).blockers).toContain("gate_mismatch");
});
