import { readFileSync } from "node:fs";
import { z } from "zod";
import { calibrationReport, parsePostNeeds, previewDraft } from "@rialfi/core";
import { SEED_CAMPAIGNS } from "./seed";

// Use the published campaign briefs; never trust caller-provided predictions or connect to the ledger.
const schema = z.array(
  z
    .object({
      creator: z.string().trim().min(1),
      source: z.string().url(),
      text: z.string().trim().min(1).max(8000),
      topic: z.string().trim().min(1),
      language: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z]{2,3}$/),
      split: z.enum(["train", "holdout"]),
      media: z.boolean().optional(),
      quoting: z.boolean().optional(),
      ratings: z.array(z.object({ reviewer: z.string().trim().min(1), score: z.number().min(0).max(100) }).strict()).min(1),
    })
    .strict(),
);

function main() {
  if (!process.argv[2]) throw new Error("Pass the path to a private JSON array of independently rated X posts.");
  const batches = process.argv.slice(2).map((path) => {
    const parsed = schema.safeParse(JSON.parse(readFileSync(path, "utf8")));
    if (!parsed.success) throw new Error("Invalid input at " + parsed.error.issues[0]?.path.join("."));
    return parsed.data;
  });
  const batch = batches[0]!;
  for (const other of batches.slice(1)) {
    if (other.length !== batch.length) throw new Error("Different sample counts");
    batch.forEach((row, i) => {
      const { ratings, ...a } = row;
      const { ratings: more, ...b } = other[i]!;
      if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error("Sample mismatch at row " + (i + 1));
      ratings.push(...more);
    });
  }
  const rows = batch.map((r, i) => {
    const brief = SEED_CAMPAIGNS.find((c) => c.slug === r.topic);
    if (!brief) throw new Error("Unknown topic on row " + (i + 1));
    const score = previewDraft({
      topic: r.topic,
      text: r.text,
      media: r.media,
      quoting: r.quoting,
      knowledge: brief.kb,
      needs: parsePostNeeds(brief.postNeeds, brief.mustMention),
      example: brief.example,
    })!;
    return { ...r, prediction: score.score };
  });
  const report = calibrationReport(rows);
  console.log(JSON.stringify(report, null, 2));
  if (report.status === "blocked") process.exitCode = 2;
}
main();
