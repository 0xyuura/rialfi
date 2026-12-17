-- X accounts are now linked by authorizing RialFi on X (OAuth 2.0 with PKCE), not by a verification post.
-- One row per sign-in attempt: the state X hands back, bound to the wallet that started it.
CREATE TABLE IF NOT EXISTS x_oauth_states (
    state          VARCHAR(64) PRIMARY KEY,
    creator_id     UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    code_verifier  VARCHAR(128) NOT NULL,
    redirect_uri   TEXT NOT NULL,
    return_to      TEXT NOT NULL,
    expires_at     TIMESTAMPTZ NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- What X returned at sign-in: the name and picture shown on the board and the flex card.
ALTER TABLE social_identities ADD COLUMN IF NOT EXISTS display_name VARCHAR(64);
ALTER TABLE social_identities ADD COLUMN IF NOT EXISTS avatar_url TEXT;

-- Only accounts authorized on X count from here on. Accounts linked by a post or in demo mode stay on
-- record but stop counting; the same X account comes back, with its posts, once it is authorized.
UPDATE social_identities SET is_active = FALSE WHERE proof_method <> 'x_oauth2' AND is_active;
UPDATE creators SET current_tier = 0 WHERE current_tier <> 0;
-- Stored syncs are derived data; the next request rebuilds the board from authorized accounts only.
DELETE FROM leaderboard_syncs;
