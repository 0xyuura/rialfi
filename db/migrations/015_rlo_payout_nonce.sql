-- A payout is signed before it is broadcast: its hash and raw transaction are stored first, so a
-- slow transfer is rebroadcast as the same transaction (same nonce, same hash) and can never be paid twice.
ALTER TABLE rlo_payouts ADD COLUMN IF NOT EXISTS tx_nonce BIGINT;
ALTER TABLE rlo_payouts ADD COLUMN IF NOT EXISTS raw_tx TEXT;
