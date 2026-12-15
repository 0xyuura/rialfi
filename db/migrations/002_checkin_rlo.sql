-- Daily Check-In & $RLO ledger — verbatim from docs/BLUEPRINT-UI-UX-AND-RLO.md §3
CREATE TYPE checkin_mode AS ENUM ('free_sig', 'rlo_boosted', 'auto_via_submit');
CREATE TYPE rlo_tx_type AS ENUM (
    'checkin_deposit', 'checkin_milestone_refund',
    'submission_deposit', 'submission_pass_refund',
    'submission_slop_slash', 'engagement_refresh_fee',
    'dispute_bond', 'dispute_refund'
);

-- 1. Riwayat Daily Check-In per kreator per hari UTC
CREATE TABLE daily_checkins (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id          UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    utc_day             DATE NOT NULL,
    mode                checkin_mode NOT NULL,
    streak_day_count    INTEGER NOT NULL CHECK (streak_day_count >= 1),
    rlo_amount_atto     NUMERIC(38, 0) NOT NULL DEFAULT 0,
    onchain_tx_hash     CHAR(66),
    used_rest_day       BOOLEAN NOT NULL DEFAULT FALSE,
    consistency_points  SMALLINT NOT NULL DEFAULT 5,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (creator_id, utc_day)
);
CREATE INDEX idx_daily_checkins_creator_day ON daily_checkins(creator_id, utc_day DESC);

-- 2. Ringkasan Streak & Kuota Voucher per kreator
CREATE TABLE creator_streaks (
    creator_id              UUID PRIMARY KEY REFERENCES creators(id) ON DELETE CASCADE,
    current_streak          INTEGER NOT NULL DEFAULT 0,
    best_streak             INTEGER NOT NULL DEFAULT 0,
    last_checkin_day        DATE,
    rest_day_available      BOOLEAN NOT NULL DEFAULT TRUE,
    rest_day_used_at        DATE,
    free_submit_vouchers    SMALLINT NOT NULL DEFAULT 1, -- 1 free voucher for first-time users
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Buku besar deposit/refund/slash $RLO untuk audit & rekonsiliasi on-chain
CREATE TABLE rlo_ledger (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id          UUID NOT NULL REFERENCES creators(id),
    submission_id       UUID REFERENCES submissions(id),
    tx_type             rlo_tx_type NOT NULL,
    amount_atto         NUMERIC(38, 0) NOT NULL, -- positif = masuk ke kreator, negatif = keluar/slash
    onchain_tx_hash     CHAR(66),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_rlo_ledger_creator ON rlo_ledger(creator_id, created_at DESC);
