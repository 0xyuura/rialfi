-- Six ranked tiers (Stone, Silver, Gold, Emerald, Sapphire, Legend): tier ids now run 0..6.
-- Closed epochs keep the tier ids they were published with, because their Merkle roots commit to them.
ALTER TABLE creators          DROP CONSTRAINT IF EXISTS creators_current_tier_check;
ALTER TABLE creators          ADD  CONSTRAINT creators_current_tier_check CHECK (current_tier BETWEEN 0 AND 6);
ALTER TABLE campaigns         DROP CONSTRAINT IF EXISTS campaigns_min_tier_check;
ALTER TABLE campaigns         ADD  CONSTRAINT campaigns_min_tier_check CHECK (min_tier BETWEEN 0 AND 6);
ALTER TABLE epoch_scores      DROP CONSTRAINT IF EXISTS epoch_scores_tier_check;
ALTER TABLE epoch_scores      ADD  CONSTRAINT epoch_scores_tier_check CHECK (tier BETWEEN 0 AND 6);
ALTER TABLE smart_engagements DROP CONSTRAINT IF EXISTS smart_engagements_engager_tier_check;
ALTER TABLE smart_engagements ADD  CONSTRAINT smart_engagements_engager_tier_check CHECK (engager_tier BETWEEN 0 AND 6);

-- Profiles: a custom avatar and cover image per creator. Images are resized in the browser and stored here,
-- so the app needs no separate file store; each upload replaces the previous one of the same kind.
CREATE TABLE IF NOT EXISTS creator_media (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id  UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    kind        VARCHAR(8) NOT NULL CHECK (kind IN ('avatar', 'cover')),
    mime        VARCHAR(16) NOT NULL CHECK (mime IN ('image/webp', 'image/jpeg', 'image/png')),
    bytes       BYTEA NOT NULL,
    byte_size   INTEGER NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS creator_media_creator_idx ON creator_media(creator_id, kind);
ALTER TABLE creators ADD COLUMN IF NOT EXISTS avatar_media_id UUID REFERENCES creator_media(id) ON DELETE SET NULL;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS cover_media_id  UUID REFERENCES creator_media(id) ON DELETE SET NULL;
