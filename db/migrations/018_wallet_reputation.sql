-- Wallet reputation: an on-chain score (0-1000) for each creator's linked wallet, read from Ethereum and Base mainnet,
-- that boosts the points of new posts from 1.00x up to 3.00x. One row per wallet, valid for one UTC day: it is read
-- again after 00:00 UTC. Each post keeps the boost it was scored with, so a later change never rewrites old points.

CREATE TABLE IF NOT EXISTS wallet_reputation (
    address        VARCHAR(66) PRIMARY KEY,          -- lower-case 0x address
    utc_day        DATE NOT NULL,                    -- the UTC day this score is valid for
    score          INTEGER NOT NULL CHECK (score BETWEEN 0 AND 1000),
    boost          NUMERIC(3, 2) NOT NULL CHECK (boost BETWEEN 1 AND 3),
    signals        JSONB NOT NULL,                   -- the raw chain readings (tx counts, balance, ENS name)
    parts          JSONB NOT NULL,                   -- points each signal added
    fetched_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_error     TEXT,                             -- the latest failed read, kept while the older score stays in use
    error_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_wallet_reputation_day ON wallet_reputation(utc_day);

ALTER TABLE submissions ADD COLUMN IF NOT EXISTS wallet_boost NUMERIC(3, 2) NOT NULL DEFAULT 1.00;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS base_points NUMERIC(12, 4);
-- Posts scored before the boost existed earned their points without it.
UPDATE submissions SET base_points = final_points WHERE base_points IS NULL AND final_points IS NOT NULL;
