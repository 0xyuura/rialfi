-- RialFi core schema — verbatim from docs/rialfi-spec.md §4 (PostgreSQL 16 + pgvector)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

CREATE TYPE social_platform AS ENUM ('x_manual', 'threads', 'bluesky', 'farcaster');
CREATE TYPE submission_status AS ENUM (
    'pending_fetch', 'duplicate_rejected', 'rate_limited',
    'evaluating', 'escalated', 'scored', 'gate_failed',
    'disputed', 'finalized', 'revoked'
);
CREATE TYPE campaign_status AS ENUM ('draft', 'active', 'settling', 'finalized', 'archived');
CREATE TYPE reward_mode AS ENUM ('reputation_only', 'access_allowlist', 'ecosystem_grant', 'partner_perk');
CREATE TYPE dispute_status AS ENUM ('open', 're_evaluating', 'upheld', 'rejected', 'expired');

-- 1. Identitas utama kreator (terjangkar ke wallet Rialo)
CREATE TABLE creators (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rialo_address       VARCHAR(66) NOT NULL UNIQUE,
    display_name        VARCHAR(64),
    referrer_id         UUID REFERENCES creators(id),
    passport_token_id   NUMERIC(78, 0),
    current_rep_score   SMALLINT NOT NULL DEFAULT 0 CHECK (current_rep_score BETWEEN 0 AND 1000),
    current_tier        SMALLINT NOT NULL DEFAULT 0 CHECK (current_tier BETWEEN 0 AND 5),
    is_suspended        BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Akun sosial terverifikasi lintas-platform (tanpa token API X untuk reward)
CREATE TABLE social_identities (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id          UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    platform            social_platform NOT NULL,
    platform_user_id    VARCHAR(128) NOT NULL, -- X numeric/handle, DID (Bluesky), FID (Farcaster), Threads ID
    handle              VARCHAR(128) NOT NULL,
    proof_method        VARCHAR(32) NOT NULL,  -- 'bio_challenge_tee', 'atproto_did_sig', 'farcaster_fid_sig', 'zktls'
    proof_hash          CHAR(66) NOT NULL,
    verified_at         TIMESTAMPTZ NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (platform, platform_user_id)
);
CREATE INDEX idx_social_identities_creator ON social_identities(creator_id);

-- 3. Epoch bi-weekly (14 hari) untuk Merkle root & decay
CREATE TABLE epochs (
    epoch_id            INTEGER PRIMARY KEY,
    starts_at           TIMESTAMPTZ NOT NULL,
    ends_at             TIMESTAMPTZ NOT NULL,
    alpha_exponent      NUMERIC(4, 2) NOT NULL DEFAULT 1.50,
    p_ref_95            NUMERIC(18, 6),
    merkle_root         CHAR(66),
    ipfs_manifest_cid   VARCHAR(128),
    onchain_tx_hash     CHAR(66),
    is_finalized        BOOLEAN NOT NULL DEFAULT FALSE,
    finalized_at        TIMESTAMPTZ,
    CHECK (ends_at > starts_at)
);

-- 4. Kampanye ekosistem & mitra (wajib patuh kebijakan X Jan 2026)
CREATE TABLE campaigns (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug                VARCHAR(80) NOT NULL UNIQUE,
    partner_address     VARCHAR(66) NOT NULL,
    title               VARCHAR(140) NOT NULL,
    brief_markdown      TEXT NOT NULL,
    knowledge_base_cid  VARCHAR(128) NOT NULL,
    reward_mode         reward_mode NOT NULL,
    allowed_platforms   social_platform[] NOT NULL DEFAULT ARRAY['x_manual','bluesky','farcaster','threads']::social_platform[],
    min_tier            SMALLINT NOT NULL DEFAULT 1 CHECK (min_tier BETWEEN 0 AND 5),
    vault_contract      VARCHAR(66),
    status              campaign_status NOT NULL DEFAULT 'draft',
    starts_at           TIMESTAMPTZ NOT NULL,
    ends_at             TIMESTAMPTZ NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Submission konten kanonis lintas-platform
CREATE TABLE submissions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    epoch_id            INTEGER NOT NULL REFERENCES epochs(epoch_id),
    campaign_id         UUID REFERENCES campaigns(id),
    creator_id          UUID NOT NULL REFERENCES creators(id),
    social_identity_id  UUID NOT NULL REFERENCES social_identities(id),
    platform            social_platform NOT NULL,
    external_post_id    VARCHAR(128) NOT NULL,
    canonical_url       TEXT NOT NULL,
    content_text        TEXT NOT NULL,
    content_hash        CHAR(66) NOT NULL,
    media_urls          JSONB NOT NULL DEFAULT '[]'::JSONB,
    has_original_media  BOOLEAN NOT NULL DEFAULT FALSE,
    tee_attestation_hex TEXT,
    embedding           VECTOR(1536),
    max_similarity      NUMERIC(5, 4),
    -- Engagement snapshot (peak tweet untuk thread)
    likes_count         INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
    reposts_count       INTEGER NOT NULL DEFAULT 0 CHECK (reposts_count >= 0),
    replies_count       INTEGER NOT NULL DEFAULT 0 CHECK (replies_count >= 0),
    impressions_count   INTEGER NOT NULL DEFAULT 0 CHECK (impressions_count >= 0),
    engagement_refreshed BOOLEAN NOT NULL DEFAULT FALSE,
    -- Hasil konsensus
    gate_scores         SMALLINT[4], -- [G1, G2, G3, G4]
    m_gate              NUMERIC(4, 2) NOT NULL DEFAULT 0,
    q_qual              NUMERIC(6, 4) NOT NULL DEFAULT 0,
    q_eng               NUMERIC(6, 4) NOT NULL DEFAULT 0,
    reply_quality       NUMERIC(5, 4) NOT NULL DEFAULT 0,
    final_points        NUMERIC(12, 4) NOT NULL DEFAULT 0,
    status              submission_status NOT NULL DEFAULT 'pending_fetch',
    posted_at           TIMESTAMPTZ NOT NULL,
    submitted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    scored_at           TIMESTAMPTZ,
    UNIQUE (platform, external_post_id)
);
CREATE INDEX idx_submissions_epoch_creator ON submissions(epoch_id, creator_id, status);
CREATE INDEX idx_submissions_embedding ON submissions USING hnsw (embedding vector_cosine_ops);

-- 6. Jejak evaluasi per model dalam Panel AI 3 Model (audit transparan)
CREATE TABLE ai_evaluations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id       UUID NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    round_number        SMALLINT NOT NULL DEFAULT 1, -- 1 = panel 3 model, 2 = eskalasi 5 model / dispute
    model_provider      VARCHAR(32) NOT NULL,        -- 'anthropic', 'google', 'openai', 'meta'
    model_id            VARCHAR(64) NOT NULL,
    prompt_version      VARCHAR(24) NOT NULL,
    g_alignment         SMALLINT NOT NULL CHECK (g_alignment BETWEEN 0 AND 2),
    g_accuracy          SMALLINT NOT NULL CHECK (g_accuracy BETWEEN 0 AND 2),
    g_compliance        SMALLINT NOT NULL CHECK (g_compliance BETWEEN 0 AND 2),
    g_originality       SMALLINT NOT NULL CHECK (g_originality BETWEEN 0 AND 2),
    ep_score            NUMERIC(3, 2) NOT NULL CHECK (ep_score BETWEEN 0 AND 5),
    tq_score            NUMERIC(3, 2) NOT NULL CHECK (tq_score BETWEEN 0 AND 5),
    me_score            NUMERIC(3, 2) NOT NULL CHECK (me_score BETWEEN 0 AND 5),
    qr_score            NUMERIC(4, 3) NOT NULL CHECK (qr_score BETWEEN 0 AND 1),
    slop_flags          TEXT[] NOT NULL DEFAULT '{}',
    reasoning_json      JSONB NOT NULL,
    response_hash       CHAR(66) NOT NULL,
    latency_ms          INTEGER,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (submission_id, round_number, model_provider, model_id)
);

-- 7. Skor & Merkle leaf per kreator per epoch
CREATE TABLE epoch_scores (
    epoch_id            INTEGER NOT NULL REFERENCES epochs(epoch_id),
    creator_id          UUID NOT NULL REFERENCES creators(id),
    valid_submissions   SMALLINT NOT NULL DEFAULT 0,
    raw_epoch_points    NUMERIC(18, 6) NOT NULL DEFAULT 0,
    curved_score        NUMERIC(24, 6) NOT NULL DEFAULT 0,
    mindshare_bps       INTEGER NOT NULL DEFAULT 0 CHECK (mindshare_bps BETWEEN 0 AND 1000000), -- 1e6 = 100%
    rep_social          SMALLINT NOT NULL DEFAULT 0 CHECK (rep_social BETWEEN 0 AND 1000),
    rep_onchain         SMALLINT NOT NULL DEFAULT 0 CHECK (rep_onchain BETWEEN 0 AND 1000),
    rep_trust           SMALLINT NOT NULL DEFAULT 0 CHECK (rep_trust BETWEEN 0 AND 1000),
    rep_total           SMALLINT NOT NULL DEFAULT 0 CHECK (rep_total BETWEEN 0 AND 1000),
    tier                SMALLINT NOT NULL DEFAULT 0 CHECK (tier BETWEEN 0 AND 5),
    rank_in_epoch       INTEGER,
    merkle_leaf_hash    CHAR(66),
    merkle_proof        JSONB, -- Array<bytes32>
    PRIMARY KEY (epoch_id, creator_id)
);
CREATE INDEX idx_epoch_scores_rank ON epoch_scores(epoch_id, rep_total DESC, mindshare_bps DESC);

-- 8. Gerbang akses mitra (mirroring on-chain AccessGate)
CREATE TABLE access_gates (
    gate_id             BIGINT PRIMARY KEY,
    partner_address     VARCHAR(66) NOT NULL,
    name                VARCHAR(120) NOT NULL,
    min_tier            SMALLINT NOT NULL DEFAULT 1,
    min_rep_score       SMALLINT NOT NULL DEFAULT 0,
    min_mindshare_bps   INTEGER NOT NULL DEFAULT 0,
    required_epoch_id   INTEGER REFERENCES epochs(epoch_id),
    max_claims          INTEGER,
    claimed_count       INTEGER NOT NULL DEFAULT 0,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Banding & challenge on-chain
CREATE TABLE disputes (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    onchain_dispute_id  BIGINT UNIQUE,
    submission_id       UUID NOT NULL REFERENCES submissions(id),
    challenger_id       UUID NOT NULL REFERENCES creators(id),
    reason_code         VARCHAR(40) NOT NULL, -- 'MISSCORED_AI', 'PLAGIARISM', 'BOT_ENGAGEMENT', 'FACTUAL_ERROR'
    evidence_cid        VARCHAR(128) NOT NULL,
    bond_amount_atto    NUMERIC(38, 0) NOT NULL,
    status              dispute_status NOT NULL DEFAULT 'open',
    resolution_notes    TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at         TIMESTAMPTZ
);
