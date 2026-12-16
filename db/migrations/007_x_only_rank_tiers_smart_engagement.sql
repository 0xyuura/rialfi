-- X only: campaigns accept X posts by default, and existing campaigns switch to X.
ALTER TABLE campaigns ALTER COLUMN allowed_platforms SET DEFAULT ARRAY['x_manual']::social_platform[];
UPDATE campaigns SET allowed_platforms = ARRAY['x_manual']::social_platform[] WHERE allowed_platforms <> ARRAY['x_manual']::social_platform[];

-- Smart engagement: public X replies and quotes from verified RialFi creators on another creator's scored post.
-- The weight is fixed when the interaction is recorded (engager tier × kind), so later tier changes do not rewrite history.
CREATE TABLE IF NOT EXISTS smart_engagements (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    epoch_id              INTEGER NOT NULL,
    engager_id            UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    target_creator_id     UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    target_submission_id  UUID NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    kind                  VARCHAR(8) NOT NULL CHECK (kind IN ('quote', 'reply')),
    engager_tier          SMALLINT NOT NULL CHECK (engager_tier BETWEEN 0 AND 5),
    weight                NUMERIC(8, 3) NOT NULL CHECK (weight >= 0),
    engager_post_id       VARCHAR(64) NOT NULL UNIQUE,
    engager_post_url      TEXT NOT NULL,
    content_text          TEXT NOT NULL,
    source                VARCHAR(12) NOT NULL CHECK (source IN ('logged', 'submission')),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (engager_id <> target_creator_id),
    UNIQUE (engager_id, target_submission_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_smart_eng_target ON smart_engagements(epoch_id, target_creator_id);
CREATE INDEX IF NOT EXISTS idx_smart_eng_engager_day ON smart_engagements(engager_id, created_at);

ALTER TABLE epoch_scores ADD COLUMN IF NOT EXISTS smart_engagement NUMERIC(12, 3) NOT NULL DEFAULT 0;
ALTER TABLE epoch_scores ADD COLUMN IF NOT EXISTS total_points NUMERIC(18, 6) NOT NULL DEFAULT 0;

-- X posts that quote or reply to another post: a scored submission that quotes or replies to
-- another creator's scored post is smart engagement too.
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS quoted_post_id VARCHAR(64);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS reply_to_post_id VARCHAR(64);
