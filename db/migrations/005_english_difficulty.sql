-- UI language moved to English: campaign difficulty values become beginner / intermediate / builder.
ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_difficulty_check;
UPDATE campaigns SET difficulty = 'beginner' WHERE difficulty = 'pemula';
UPDATE campaigns SET difficulty = 'intermediate' WHERE difficulty = 'menengah';
ALTER TABLE campaigns ALTER COLUMN difficulty SET DEFAULT 'beginner';
ALTER TABLE campaigns ADD CONSTRAINT campaigns_difficulty_check CHECK (difficulty IN ('beginner', 'intermediate', 'builder'));
