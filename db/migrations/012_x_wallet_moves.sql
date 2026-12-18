-- Each time an X account moves from one wallet to another. An X account may change wallets once every
-- 30 days, so one person cannot carry the same X account across many wallets.
CREATE TABLE IF NOT EXISTS identity_wallet_moves (
    id                BIGSERIAL PRIMARY KEY,
    platform          social_platform NOT NULL,
    platform_user_id  VARCHAR(128) NOT NULL,
    from_creator_id   UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    to_creator_id     UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    moved_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_identity_wallet_moves_account ON identity_wallet_moves(platform, platform_user_id, moved_at DESC);
