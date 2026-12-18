-- No more epochs. Points, mindshare and tiers are all-time; the leaderboard sync (every 6 hours) publishes a
-- standings snapshot whose Merkle root goes to ScoreRoot with its own 48-hour challenge window.
-- The scoring contracts were redeployed without epochs (ScoreRoot replaces EpochScoreRoot), so roots, passports,
-- disputes and gate claims recorded against the old contracts are not carried over.

CREATE TABLE IF NOT EXISTS snapshots (
    merkle_root         CHAR(66) PRIMARY KEY,
    as_of               TIMESTAMPTZ NOT NULL UNIQUE,
    slot_at             TIMESTAMPTZ NOT NULL,
    content_hash        CHAR(66) NOT NULL,
    p_ref_95            NUMERIC(18, 6) NOT NULL DEFAULT 0,
    total_creators      INTEGER NOT NULL DEFAULT 0,
    ipfs_manifest_cid   VARCHAR(128) NOT NULL,
    manifest_json       JSONB NOT NULL,
    status              VARCHAR(12) NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'challenged', 'finalized', 'voided')),
    proposed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    challenge_deadline  TIMESTAMPTZ NOT NULL,
    finalized_at        TIMESTAMPTZ,
    propose_tx_hash     CHAR(66),
    finalize_tx_hash    CHAR(66)
);
CREATE INDEX IF NOT EXISTS idx_snapshots_status ON snapshots(status, as_of DESC);

CREATE TABLE IF NOT EXISTS snapshot_leaves (
    merkle_root         CHAR(66) NOT NULL REFERENCES snapshots(merkle_root) ON DELETE CASCADE,
    creator_id          UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    rank                INTEGER NOT NULL,
    valid_submissions   INTEGER NOT NULL DEFAULT 0,
    points              NUMERIC(18, 6) NOT NULL DEFAULT 0,
    smart_engagement    NUMERIC(14, 3) NOT NULL DEFAULT 0,
    mindshare_bps       INTEGER NOT NULL CHECK (mindshare_bps BETWEEN 0 AND 1000000),
    rep_social          SMALLINT NOT NULL CHECK (rep_social BETWEEN 0 AND 1000),
    rep_onchain         SMALLINT NOT NULL CHECK (rep_onchain BETWEEN 0 AND 1000),
    rep_trust           SMALLINT NOT NULL CHECK (rep_trust BETWEEN 0 AND 1000),
    rep_total           SMALLINT NOT NULL CHECK (rep_total BETWEEN 0 AND 1000),
    tier                SMALLINT NOT NULL CHECK (tier BETWEEN 0 AND 6),
    leaf_hash           CHAR(66) NOT NULL,
    proof               JSONB NOT NULL,
    PRIMARY KEY (merkle_root, creator_id)
);
CREATE INDEX IF NOT EXISTS idx_snapshot_leaves_creator ON snapshot_leaves(creator_id);

-- A sync records whether its snapshot was checked (published, or skipped because nothing changed).
ALTER TABLE leaderboard_syncs ADD COLUMN IF NOT EXISTS snapshot_checked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE leaderboard_syncs DROP COLUMN IF EXISTS epoch_id;
ALTER TABLE leaderboard_rows DROP COLUMN IF EXISTS epoch_points;

-- Appeals against a published snapshot point at its root. Ids from the old DisputeModule are kept for the record.
ALTER TABLE disputes ADD COLUMN IF NOT EXISTS snapshot_root CHAR(66);
ALTER TABLE disputes ADD COLUMN IF NOT EXISTS legacy_onchain_dispute_id BIGINT;
UPDATE disputes SET legacy_onchain_dispute_id = onchain_dispute_id, onchain_dispute_id = NULL WHERE onchain_dispute_id IS NOT NULL;

-- Gates: a freshness limit in seconds replaces "a score in epoch N".
ALTER TABLE access_gates ADD COLUMN IF NOT EXISTS max_age_seconds BIGINT;
ALTER TABLE access_gates DROP COLUMN IF EXISTS required_epoch_id;
-- On-chain claims were made on the old AccessGate; the new one starts empty.
DELETE FROM access_gate_claims WHERE onchain_tx_hash IS NOT NULL;
UPDATE access_gates g SET claimed_count = (SELECT COUNT(*) FROM access_gate_claims c WHERE c.gate_id = g.gate_id);

-- Epoch columns and tables go.
DROP INDEX IF EXISTS idx_submissions_epoch_creator;
ALTER TABLE submissions DROP COLUMN IF EXISTS epoch_id;
CREATE INDEX IF NOT EXISTS idx_submissions_creator_status ON submissions(creator_id, status);
DROP INDEX IF EXISTS idx_smart_eng_target;
ALTER TABLE smart_engagements DROP COLUMN IF EXISTS epoch_id;
CREATE INDEX IF NOT EXISTS idx_smart_eng_target ON smart_engagements(target_creator_id);
DROP TABLE IF EXISTS epoch_scores;
DROP TABLE IF EXISTS epochs;
