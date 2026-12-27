-- X-only accounts do not have a signing address or a ledger balance.
CREATE TABLE community_members (
  x_id text PRIMARY KEY,
  handle text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE community_sessions (
  digest text PRIMARY KEY,
  member text NOT NULL REFERENCES community_members(x_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX community_sessions_expiry ON community_sessions(expires_at);
CREATE INDEX community_sessions_member ON community_sessions(member);

CREATE TABLE contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member text NOT NULL REFERENCES community_members(x_id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('Code','Tutorial','Demo','Research','Translation','Community')),
  title text NOT NULL,
  description text NOT NULL,
  evidence text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  review_note text,
  CHECK ((status='pending') = (reviewed_at IS NULL))
);
CREATE UNIQUE INDEX contributions_pending_by_member ON contributions(member,evidence) WHERE status='pending';
CREATE UNIQUE INDEX contributions_accepted_evidence ON contributions(evidence) WHERE status='approved';
CREATE INDEX contributions_history ON contributions(member,created_at DESC);
CREATE INDEX contributions_queue ON contributions(status,reviewed_at DESC,created_at);
ALTER TABLE submissions ADD COLUMN scoring_mode text CHECK (scoring_mode IN ('live','heuristic'));
CREATE INDEX submissions_discovery ON submissions(scored_at DESC) WHERE scoring_mode='live';
