-- What a campaign asks every post to include, beyond the accounts in must_mention: hashtags, a post to quote,
-- a link, media and a minimum length (packages/core/src/post-rules.ts reads it). The seed fills it per topic and
-- carries it to the open and queued runs; the rotation copies it into each new run.
ALTER TABLE campaign_topics ADD COLUMN IF NOT EXISTS post_needs JSONB NOT NULL DEFAULT '{}'::JSONB;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS post_needs JSONB NOT NULL DEFAULT '{}'::JSONB;
