-- Wallet security: sign-in sessions held by the server (revocable, listed on the profile),
-- and the site a sign-in request was made for (EIP-4361 domain binding).

CREATE TABLE auth_sessions (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id    UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    rialo_address VARCHAR(66) NOT NULL,
    device        VARCHAR(80),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at    TIMESTAMPTZ NOT NULL,
    revoked_at    TIMESTAMPTZ
);
CREATE INDEX idx_auth_sessions_creator ON auth_sessions(creator_id, revoked_at);

ALTER TABLE auth_nonces ADD COLUMN domain VARCHAR(255);
ALTER TABLE auth_nonces ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX idx_auth_nonces_created ON auth_nonces(rialo_address, created_at);
