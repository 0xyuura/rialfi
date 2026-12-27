import { isDuplicate } from "@rialfi/core";
import { one, toVector, type Queryable } from "../db";

// Reuse exactly the quota status list at preflight and inside the insert transaction.
export const ACTIVE_STATUSES = "('pending_fetch','evaluating','escalated','scored','gate_failed','disputed','finalized')";

type Candidate = { creator: string; platform: string; externalId: string; text: string; embedding: number[]; demo: boolean };

export async function checkOriginality(db: Queryable, input: Candidate) {
  const eligible = `status IN ${ACTIVE_STATUSES} AND NOT (platform=$2 AND external_post_id=$3)
    AND snapshot_source=$4`;
  const result = await one<{ cosine: number; coverage: number }>(
    db,
    `
    WITH incoming AS (SELECT rialfi_grams($5::text) AS grams)
    SELECT
      COALESCE((SELECT 1 - (embedding <=> $1::vector) FROM submissions
        WHERE embedding IS NOT NULL AND ${eligible}
        ORDER BY embedding <=> $1::vector LIMIT 1),0) AS cosine,
      COALESCE((SELECT max(rialfi_overlap(rialfi_grams(content_text),incoming.grams))
        FROM submissions CROSS JOIN incoming
        WHERE creator_id<>$6 AND ${eligible} AND rialfi_grams(content_text) && incoming.grams),0) AS coverage`,
    [toVector(input.embedding), input.platform, input.externalId, input.demo ? "demo" : "live", input.text, input.creator],
  );
  const cosine = Math.min(1, Math.max(0, Number(result!.cosine)));
  const coverage = Number(result!.coverage);
  const similarity = Math.max(cosine, coverage);
  const blocked = isDuplicate(similarity);
  const detail =
    coverage > cosine
      ? `${Math.round(coverage * 100)}% of the shorter text’s distinct four-word passages overlap with another creator’s post.`
      : `Closest text similarity ${(cosine * 100).toFixed(1)}%.`;
  return { similarity, blocked, detail, coverage };
}

// Returned only in the authenticated moderation queue. A match is a review signal,
// never a public accusation or an automatic decision that the earlier claimant owns it.
export const proofMatch = `
  SELECT other.id, other.title, other.description, other.evidence, other.status, other.member=p.member AS same_member,
    rialfi_evidence(other.evidence)=rialfi_evidence(p.evidence) AS same_evidence,
    CASE WHEN rialfi_prose(p.description)<>'' AND rialfi_prose(other.description)=rialfi_prose(p.description)
      THEN 1 ELSE rialfi_overlap(rialfi_grams(p.description),rialfi_grams(other.description)) END AS coverage
  FROM contributions other
  WHERE other.id<>p.id AND other.status<>'rejected'
    AND (rialfi_evidence(other.evidence)=rialfi_evidence(p.evidence)
      OR rialfi_grams(other.description) && rialfi_grams(p.description)
      OR (cardinality(rialfi_grams(p.description))=0 AND rialfi_prose(other.description)=rialfi_prose(p.description)))
`;

export const proofSignals = `
  SELECT COALESCE(jsonb_agg(to_jsonb(h) ORDER BY h.id),'[]'::jsonb) AS matches
  FROM (SELECT * FROM (${proofMatch}) hits WHERE same_evidence OR coverage>=0.65
    ORDER BY same_evidence DESC,coverage DESC,id LIMIT 10) h`;
