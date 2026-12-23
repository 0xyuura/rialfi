-- Deleting an account (services/account.ts).
--
-- Deleting a creator removes their data. A few records are not theirs alone, so they outlive the creator
-- row with the link to it cleared:
--   * rlo_spent_txs: a payment transaction is spent once, whoever made it; forgetting it would let the same
--     transfer pay for a second submission.
--   * rlo_welcome_grants: the 500 $RLO welcome is once per X account and once per wallet, deletion included.
--   * rlo_checkin_rewards: the daily check-in reward is once per X account per day, deletion included.
--   * identity_wallet_moves: an X account changes wallets at most once in 30 days; leaving through a deleted
--     account counts as a move (to_creator_id NULL), so deleting is not a way around the wait.

-- A confirmation nonce is good for what it was asked for and nothing else: a sign-in signature cannot
-- delete an account, and a deletion signature cannot sign anyone in.
ALTER TABLE auth_nonces ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'sign_in';

ALTER TABLE rlo_spent_txs ALTER COLUMN creator_id DROP NOT NULL;
ALTER TABLE rlo_spent_txs DROP CONSTRAINT IF EXISTS rlo_spent_txs_creator_id_fkey;
ALTER TABLE rlo_spent_txs ADD CONSTRAINT rlo_spent_txs_creator_id_fkey FOREIGN KEY (creator_id) REFERENCES creators(id) ON DELETE SET NULL;

ALTER TABLE rlo_checkin_rewards ALTER COLUMN creator_id DROP NOT NULL;
ALTER TABLE rlo_checkin_rewards DROP CONSTRAINT IF EXISTS rlo_checkin_rewards_creator_id_fkey;
ALTER TABLE rlo_checkin_rewards ADD CONSTRAINT rlo_checkin_rewards_creator_id_fkey FOREIGN KEY (creator_id) REFERENCES creators(id) ON DELETE SET NULL;

ALTER TABLE rlo_welcome_grants ALTER COLUMN creator_id DROP NOT NULL;
ALTER TABLE rlo_welcome_grants DROP CONSTRAINT IF EXISTS rlo_welcome_grants_creator_id_fkey;
ALTER TABLE rlo_welcome_grants ADD CONSTRAINT rlo_welcome_grants_creator_id_fkey FOREIGN KEY (creator_id) REFERENCES creators(id) ON DELETE SET NULL;
-- Once per wallet, kept by address so a wallet that deletes and signs in again is still the same wallet.
ALTER TABLE rlo_welcome_grants ADD COLUMN IF NOT EXISTS rialo_address VARCHAR(66);
UPDATE rlo_welcome_grants g SET rialo_address = c.rialo_address FROM creators c WHERE c.id = g.creator_id AND g.rialo_address IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS rlo_welcome_grants_address_key ON rlo_welcome_grants (rialo_address) WHERE rialo_address IS NOT NULL;

ALTER TABLE identity_wallet_moves ALTER COLUMN from_creator_id DROP NOT NULL;
ALTER TABLE identity_wallet_moves ALTER COLUMN to_creator_id DROP NOT NULL;
ALTER TABLE identity_wallet_moves DROP CONSTRAINT IF EXISTS identity_wallet_moves_from_creator_id_fkey;
ALTER TABLE identity_wallet_moves DROP CONSTRAINT IF EXISTS identity_wallet_moves_to_creator_id_fkey;
ALTER TABLE identity_wallet_moves ADD CONSTRAINT identity_wallet_moves_from_creator_id_fkey FOREIGN KEY (from_creator_id) REFERENCES creators(id) ON DELETE SET NULL;
ALTER TABLE identity_wallet_moves ADD CONSTRAINT identity_wallet_moves_to_creator_id_fkey FOREIGN KEY (to_creator_id) REFERENCES creators(id) ON DELETE SET NULL;
-- 'move' (another wallet signed in with the X account) or 'deleted' (the account holding it was deleted).
ALTER TABLE identity_wallet_moves ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT 'move';
ALTER TABLE identity_wallet_moves DROP CONSTRAINT IF EXISTS identity_wallet_moves_reason_check;
ALTER TABLE identity_wallet_moves ADD CONSTRAINT identity_wallet_moves_reason_check CHECK (reason IN ('move', 'deleted'));
-- The wallet an X account left by deletion: the same wallet may take it back without waiting.
ALTER TABLE identity_wallet_moves ADD COLUMN IF NOT EXISTS from_address VARCHAR(66);
