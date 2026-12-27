# Originality checks and independent review

## Review workflow

1. Open /review and enter original, public X posts. Check authorship and the source manually. Include borderline work and off-topic posts as well as strong examples. Use a consistent pseudonymous creator code and language. Keep every creator within either Training or Validation. Reserve validation before tuning. Verify media and quoted posts at the source.
2. Download the unrated batch. The source links identify accounts. Keep the files private and outside Git. Give the same batch to two independent reviewers. Each opens it on /review and uses a different code. Reviewers do not see model scores or other ratings. The page uses browser memory only. Save before leaving.
3. Check the campaign requirements and originality first. Assign zero for failed requirements, an unrelated post or confirmed copying. For passing text, allow 47 for depth and 53 for technical detail. Do not score popularity or infer authorship from similarity alone. Resolve spreads over 20 by checking the source and commissioning a fresh review.
4. Download the two ratings files separately. From the repository root run `pnpm --filter @rialfi/api exec tsx src/scripts/calibrate.ts /absolute/path/a.json /absolute/path/b.json`. The runner accepts a premerged file too. It verifies matching sample order, distinct reviewer codes, score range, canonical post IDs, normalized exact copies and creator separation. Codes are self-declared. The operator must verify reviewer independence, that each URL matches the original text, and that near copies do not leak across splits. No samples are posted to the app.
5. The runner replays the seeded rubric and reports aggregate errors, false passes, false rejects and reviewer disagreement. It fits a candidate offset from the median training residual on passing posts, limited to 10 points either way. Failed gates stay zero. No offset is automatically deployed. If rules or topics change, rerun on a fresh holdout. Inspect individual failures privately.

Initial screening defaults are conservative engineering choices. They are not a validated reward policy. At least 30 passing training pairs and 20 validation samples are needed, with ten creators and both classes per split. Each represented language and topic needs five holdout examples. The candidate must not worsen holdout mean absolute error, exceed 10 overall or 12 per segment, or show any gate mismatch or excessive reviewer spread. A blocked report exits with status 2. Otherwise the next step is manual review. Even a passing report cannot authorize or trigger payment. Existing check-in or signup benefits are independent. This is a text calibration tool, not a financial or identity control.

## Initial REX topic check, 28 December 2026

Twenty distinct English public post excerpts from indexed social mirrors were assessed for whether they explained REX. Labels are an engineering assessment of the visible excerpts, not human quality ratings, a random sample, or verified authorship. Some excerpts may be incomplete. No raw posts were added to the repository. Do not reuse these same examples as a blind validation set.

| Source profiles in the public index | Excerpts | Relevant | Original topic errors | Revised topic errors |
|---|---:|---:|---:|---:|
| Development · JackS48301, Mantle57222, neser_nk, itszimal_, soullmon_, _bettermee | 11 | 3 | 2 | 0 |
| Secondary check · emmydennis82321, NineMay_ID, BoPoo0, _neitinoz, mollyy_xyz | 9 | 2 | 1 | 0 |

These are checks of topic coverage alone. The REX threshold moved from two to three out of four concept groups. A vocabulary list and generic identity discussion no longer pass simply by naming two groups. Across the 20 excerpts the full draft checker previously gave four positive scores. It now gives two. Three relevant excerpts still fail separate campaign requirements. This does not validate the numeric score scale, other topics or other languages. Obtain full source URLs and two independent ratings for fresh samples before considering any rewards.

## Cross-account checks

Apply migration 101 after 100 in the standard public schema. It indexes existing posts and pending or approved contributions. The query compares live posts to live posts and simulations to simulations, across campaigns. Existing cosine checks include self-reuse. A separate cross-creator check normalizes Unicode, strips links, tags and punctuation, and measures distinct shared four-word fragments divided by the smaller set. It requires 12 shared fragments. Similarity at or above 88% blocks the preflight. At 65% passage overlap it warns. A match is evidence of reuse, not a determination of ownership. Private browser drafts are never searched against other accounts.

A second preflight runs before a new wallet transfer. A transaction lock serializes the final duplicate check and insert. If posts change during wallet signing, a transfer can already have happened. The payment remains available to the existing unused-transfer flow. There is no automatic refund. Watch transaction latency at higher volumes and replace the coarse lock if necessary.

Authenticated moderators use GET /api/v1/admin/contributions. Each pending entry has up to ten matches with evidence and description for comparison. Verify attribution, licenses, and team roles. On approval include the current match IDs as reviewedMatches alongside status and note. An already approved equivalent evidence URL always blocks approval. Rejection needs a reason and no acknowledgement. The public response and member history exclude the review signals. The app does not crawl linked content or detect all paraphrases, translations or image copies.

Run the API originality integration test with RIALFI_TEST_DATABASE_URL set to a dedicated test database with pgvector installed and schema creation allowed. The test creates and drops only its isolated schema.
