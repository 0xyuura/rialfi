-- Continue with X: a sign-in can start without a wallet session. Such a state has no creator yet and
-- purpose 'login'; the callback signs in the creator whose wallet already holds that X account.
ALTER TABLE x_oauth_states ALTER COLUMN creator_id DROP NOT NULL;
ALTER TABLE x_oauth_states ADD COLUMN IF NOT EXISTS purpose VARCHAR(8) NOT NULL DEFAULT 'link';
ALTER TABLE x_oauth_states DROP CONSTRAINT IF EXISTS x_oauth_states_purpose_check;
ALTER TABLE x_oauth_states ADD CONSTRAINT x_oauth_states_purpose_check
  CHECK ((purpose = 'link' AND creator_id IS NOT NULL) OR (purpose = 'login' AND creator_id IS NULL));
