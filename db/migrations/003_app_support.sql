-- Application support: auth nonces, identity challenges, campaign UX fields, submission $RLO/escrow
-- bookkeeping, on-chain activity inputs for R_chain, and gate claim mirrors.

CREATE TABLE auth_nonces (
    nonce           VARCHAR(64) PRIMARY KEY,
    rialo_address   VARCHAR(66) NOT NULL,
    message         TEXT NOT NULL,
    expires_at      TIMESTAMPTZ NOT NULL,
    used_at         TIMESTAMPTZ
);
CREATE INDEX idx_auth_nonces_address ON auth_nonces(rialo_address);

CREATE TABLE identity_challenges (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id      UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    platform        social_platform NOT NULL,
    challenge_code  VARCHAR(32) NOT NULL,
    expires_at      TIMESTAMPTZ NOT NULL,
    consumed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_identity_challenges_creator ON identity_challenges(creator_id, platform);

-- Beginner-first campaign cards (blueprint §1): difficulty, benefit badge, readable rubric & example.
ALTER TABLE campaigns
    ADD COLUMN difficulty        VARCHAR(16) NOT NULL DEFAULT 'pemula' CHECK (difficulty IN ('pemula', 'menengah', 'builder')),
    ADD COLUMN benefit_label     VARCHAR(40) NOT NULL DEFAULT 'Allowlist',
    ADD COLUMN knowledge_base    TEXT NOT NULL DEFAULT '',
    ADD COLUMN checklist         JSONB NOT NULL DEFAULT '[]'::JSONB,
    ADD COLUMN example_post      TEXT,
    ADD COLUMN access_gate_id    BIGINT REFERENCES access_gates(gate_id);

ALTER TABLE submissions
    ADD COLUMN submission_hash     CHAR(66),
    ADD COLUMN used_free_voucher   BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN deposit_atto        NUMERIC(38, 0) NOT NULL DEFAULT 0,
    ADD COLUMN deposit_tx_hash     CHAR(66),
    ADD COLUMN settle_tx_hash      CHAR(66),
    ADD COLUMN deposit_status      VARCHAR(16) NOT NULL DEFAULT 'none' CHECK (deposit_status IN ('none', 'held', 'refunded', 'slashed', 'reclaimed')),
    ADD COLUMN is_thread           BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN replies_sample      JSONB NOT NULL DEFAULT '[]'::JSONB,
    ADD COLUMN media_descriptions  JSONB NOT NULL DEFAULT '[]'::JSONB,
    ADD COLUMN slop_flags          TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN escalation_reasons  TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN quality_spread      NUMERIC(5, 3),
    ADD COLUMN ep_score            NUMERIC(3, 2),
    ADD COLUMN tq_score            NUMERIC(3, 2),
    ADD COLUMN me_score            NUMERIC(3, 2),
    ADD COLUMN snapshot_source     VARCHAR(16) NOT NULL DEFAULT 'live' CHECK (snapshot_source IN ('live', 'demo')),
    ADD COLUMN refresh_baseline_points NUMERIC(12, 4),
    ADD COLUMN eval_error          TEXT,
    ADD COLUMN eval_attempts       SMALLINT NOT NULL DEFAULT 0,
    ADD COLUMN eval_locked_until   TIMESTAMPTZ;
CREATE UNIQUE INDEX idx_submissions_hash ON submissions(submission_hash) WHERE submission_hash IS NOT NULL;
CREATE INDEX idx_submissions_creator_day ON submissions(creator_id, submitted_at DESC);

-- Inputs for R_chain (§3.5-2), filled by the Rialo indexer.
CREATE TABLE creator_chain_activity (
    creator_id          UUID PRIMARY KEY REFERENCES creators(id) ON DELETE CASCADE,
    wallet_age_days     INTEGER NOT NULL DEFAULT 0,
    ecosystem_tx_count  INTEGER NOT NULL DEFAULT 0,
    staked_rlo          NUMERIC(38, 6) NOT NULL DEFAULT 0,
    governance_votes    INTEGER NOT NULL DEFAULT 0,
    retention_balance   NUMERIC(8, 3) NOT NULL DEFAULT 0,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE access_gate_claims (
    gate_id         BIGINT NOT NULL REFERENCES access_gates(gate_id),
    creator_id      UUID NOT NULL REFERENCES creators(id),
    onchain_tx_hash CHAR(66),
    claimed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (gate_id, creator_id)
);

ALTER TABLE disputes
    ADD COLUMN deadline TIMESTAMPTZ,
    ADD COLUMN onchain_tx_hash CHAR(66);
