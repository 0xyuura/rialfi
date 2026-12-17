-- The leaderboard syncs every 6 hours (00:00, 06:00, 12:00, 18:00 UTC).
-- Each sync stores the ranking as it stood at that moment; rank and tier move only at a sync.
CREATE TABLE IF NOT EXISTS leaderboard_syncs (
    slot_at     TIMESTAMPTZ PRIMARY KEY,
    cutoff_at   TIMESTAMPTZ NOT NULL,
    taken_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    epoch_id    INT NOT NULL,
    ranked      INT NOT NULL
);

CREATE TABLE IF NOT EXISTS leaderboard_rows (
    slot_at          TIMESTAMPTZ NOT NULL REFERENCES leaderboard_syncs(slot_at) ON DELETE CASCADE,
    creator_id       UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    rank             INT NOT NULL,
    tier             SMALLINT NOT NULL,
    total_points     NUMERIC(14,4) NOT NULL,
    posts            INT NOT NULL,
    epoch_points     NUMERIC(14,4) NOT NULL,
    smart_engagement NUMERIC(14,4) NOT NULL,
    mindshare_bps    INT NOT NULL,
    PRIMARY KEY (slot_at, creator_id)
);
CREATE INDEX IF NOT EXISTS idx_leaderboard_rows_rank ON leaderboard_rows(slot_at, rank);
