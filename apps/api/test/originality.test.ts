import { test } from "vitest";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";
import pg from "pg";
import type { Ctx } from "../src/context";
import { checkOriginality } from "../src/services/originality";
import { review, submitProof, queue, mine } from "../src/services/community";

// Run against an isolated test database with pgvector installed. No production URL fallback.
const url = process.env.RIALFI_TEST_DATABASE_URL;
test.skipIf(!url)(
  "cross-creator checks, moderation and URL aliases",
  async () => {
    const schema = "qa_" + randomUUID().replaceAll("-", "");
    const db = new pg.Pool({ connectionString: url, options: "-c search_path=" + schema + ",public", max: 1 });
    const ctx = { db } as Ctx;
    try {
      await db.query("CREATE SCHEMA " + schema);
      await db.query(
        "CREATE TABLE submissions(id uuid default gen_random_uuid(),creator_id uuid NOT NULL,content_text text,embedding vector(3),status text,platform text,external_post_id text,snapshot_source text,scored_at timestamptz)",
      );
      for (const name of ["100_rialfi_contributions", "101_originality"]) {
        const sql = readFileSync(new URL("../../../db/migrations/" + name + ".sql", import.meta.url), "utf8");
        await db.query(sql.replaceAll("public.rialfi_prose", schema + ".rialfi_prose"));
      }
      const orig =
        "I tested the Rialo private computation model with a ticket application that checks an identity document at the venue and returns a public proof of age without sending personal details to the organiser or retaining a copy of the credential.";
      const candidate = {
        creator: "11111111-1111-4111-8111-111111111111",
        platform: "x_manual",
        externalId: "999",
        text: orig,
        embedding: [1, 0, 0],
        demo: false,
      };
      const other = "11111111-1111-4111-8111-222222222222";
      const test = async (text: string, blocked: boolean, patch = {}) => {
        const r = await checkOriginality(db, { ...candidate, text, ...patch });
        assert.equal(r.blocked, blocked, r.detail);
      };
      await db.query(
        "INSERT INTO submissions(creator_id,content_text,embedding,status,platform,external_post_id,snapshot_source) VALUES($1,$2,'[0,1,0]','scored','x_manual','888','live')",
        [other, orig],
      );
      await test(orig, true);
      await test(orig.toUpperCase().replace("RIALO", "RIA\u200bLO") + " https://example.com @test #tag", true);
      await test(
        "I have an observation here. " + orig + " In another test I tried a similar application for grocery deliveries.",
        true,
      );
      await test(orig.replace("public", "visible"), true);
      await test("I tested the Rialo private computation model with a different use case for my team and our project.", false);
      await test(orig, false, { demo: true });
      await test(orig, false, { externalId: "888" });
      await test(orig, false, { creator: other });
      await test(orig, true, { creator: other, embedding: [0, 1, 0] });
      await db.query("UPDATE submissions SET status='rate_limited'");
      await test(orig, false);
      const user = { id: "10", handle: "person" },
        second = { id: "11", handle: "other" };
      const proof = { title: "Identity app", description: orig, evidence: "https://x.com/alice/status/12345678", kind: "Demo" };
      const first: any = await submitProof(ctx, user, proof);
      const last: any = await submitProof(ctx, second, { ...proof, evidence: "https://twitter.com/alice/status/12345678?s=12" });
      const flagged: any = await queue(ctx);
      assert.equal(flagged.length, 2);
      assert.equal(flagged[0].matches[0].coverage, 1);
      assert.equal(flagged[0].matches[0].same_evidence, true);
      assert.equal(flagged[0].matches[0].same_member, false);
      assert.equal("matches" in (await mine(ctx, user))[0]!, false);
      const decision = { status: "approved", note: "Verified ownership with author." };
      await assert.rejects(review(ctx, first.id, decision), { code: "REVIEW_MATCHES" });
      await review(ctx, first.id, { ...decision, reviewedMatches: [last.id] });
      await assert.rejects(review(ctx, last.id, { ...decision, reviewedMatches: [first.id] }), { code: "DUPLICATE" });
      await review(ctx, last.id, { status: "rejected", note: "Link already verified." });
      await assert.rejects(submitProof(ctx, second, { ...proof, evidence: "https://x.com/i/web/status/12345678?utm_source=feed" }), {
        code: "DUPLICATE",
      });
      const near: any = await submitProof(ctx, second, {
        ...proof,
        description: orig.replace("document", "card"),
        evidence: "https://example.com/second",
      });
      await assert.rejects(review(ctx, near.id, decision), { code: "REVIEW_MATCHES" });
      const clean: any = await submitProof(ctx, second, {
        ...proof,
        description: "I documented the missing data source for this tutorial on oracle feeds and measured how much latency it adds.",
        evidence: "https://github.com/Author/Example.git/",
      });
      await review(ctx, clean.id, decision);
      await assert.rejects(submitProof(ctx, user, { ...proof, evidence: "https://github.com/author/example?tab=readme" }), {
        code: "DUPLICATE",
      });
    } finally {
      try {
        await db.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
      } finally {
        await db.end();
      }
    }
  },
  30000,
);
