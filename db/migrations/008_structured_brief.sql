-- A campaign brief in parts the judges and the creator can both check:
-- the points a post should make, the handles it must mention, and what to avoid.
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS key_points   JSONB NOT NULL DEFAULT '[]'::JSONB;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS must_mention JSONB NOT NULL DEFAULT '[]'::JSONB;
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS avoid        JSONB NOT NULL DEFAULT '[]'::JSONB;
