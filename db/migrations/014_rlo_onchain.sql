-- $RLO on a chain (Base Sepolia): the same economy as the in-app balance, settled with real transfers.
-- Grants and rewards go out from the treasury key through a payout queue, one transfer at a time.
CREATE TABLE IF NOT EXISTS rlo_payouts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id      UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    ledger_id       UUID REFERENCES rlo_ledger(id) ON DELETE SET NULL,
    to_address      VARCHAR(66),                -- the wallet it was sent to, set when sent
    amount_atto     NUMERIC(38, 0) NOT NULL CHECK (amount_atto > 0),
    reason          TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
    tx_hash         CHAR(66),
    attempts        INT NOT NULL DEFAULT 0,
    attempted_at    TIMESTAMPTZ,
    last_error      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at         TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_rlo_payouts_open ON rlo_payouts(created_at) WHERE status IN ('pending', 'sending');
CREATE INDEX IF NOT EXISTS idx_rlo_payouts_creator ON rlo_payouts(creator_id, created_at DESC);

-- A transfer to the treasury pays for exactly one thing.
CREATE TABLE IF NOT EXISTS rlo_spent_txs (
    tx_hash         CHAR(66) PRIMARY KEY,
    creator_id      UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    purpose         TEXT NOT NULL,
    amount_atto     NUMERIC(38, 0) NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- $RLO a creator earned in the app before the chain was connected is sent to their wallet once.
CREATE TABLE IF NOT EXISTS rlo_chain_carry (
    creator_id      UUID PRIMARY KEY REFERENCES creators(id) ON DELETE CASCADE,
    amount_atto     NUMERIC(38, 0) NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
