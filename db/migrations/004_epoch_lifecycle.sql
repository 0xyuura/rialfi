-- Epoch lifecycle bookkeeping for the optimistic 48h challenge window (EpochScoreRoot mirror).
ALTER TABLE epochs
    ADD COLUMN proposed_at         TIMESTAMPTZ,
    ADD COLUMN challenge_deadline  TIMESTAMPTZ,
    ADD COLUMN total_creators      INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN manifest_json       JSONB;

ALTER TABLE disputes
    ADD COLUMN reevaluation        JSONB,
    ADD COLUMN previous_points     NUMERIC(12, 4),
    ADD COLUMN evidence_text       TEXT;
