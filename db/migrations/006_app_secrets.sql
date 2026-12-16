-- Secrets a hosted deployment generates for itself when they are not set in the environment
-- (JWT signing key, admin token). Read only by the API.
CREATE TABLE IF NOT EXISTS app_secrets (
    name       TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
