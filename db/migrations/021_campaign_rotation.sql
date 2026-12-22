-- Campaign rotation: five to six campaigns are open at a time, each closing on its own day within two weeks,
-- and a new one opens from the topic library whenever one closes (services/rotation.ts).

-- The topic library: what a campaign is about, without dates. The seed keeps it up to date.
CREATE TABLE IF NOT EXISTS campaign_topics (
  topic              VARCHAR(80) PRIMARY KEY,
  position           SMALLINT NOT NULL,
  partner_address    VARCHAR(66) NOT NULL,
  title              VARCHAR(140) NOT NULL,
  brief_markdown     TEXT NOT NULL,
  knowledge_base     TEXT NOT NULL DEFAULT '',
  knowledge_base_cid VARCHAR(128) NOT NULL,
  reward_mode        reward_mode NOT NULL,
  min_tier           SMALLINT NOT NULL CHECK (min_tier BETWEEN 0 AND 6),
  difficulty         VARCHAR(16) NOT NULL CHECK (difficulty IN ('beginner','intermediate','builder')),
  benefit_label      VARCHAR(40) NOT NULL,
  checklist          JSONB NOT NULL DEFAULT '[]',
  example_post       TEXT,
  access_gate_id     BIGINT REFERENCES access_gates(gate_id),
  key_points         JSONB NOT NULL DEFAULT '[]',
  must_mention       JSONB NOT NULL DEFAULT '[]',
  avoid              JSONB NOT NULL DEFAULT '[]',
  is_enabled         BOOLEAN NOT NULL DEFAULT TRUE
);

-- Each campaign is one run of a topic: meet-rex, then meet-rex-2, and so on.
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS topic VARCHAR(80);
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS run SMALLINT NOT NULL DEFAULT 1;
UPDATE campaigns SET topic = slug WHERE topic IS NULL;
ALTER TABLE campaigns ALTER COLUMN topic SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS campaigns_topic_run ON campaigns(topic, run);
CREATE INDEX IF NOT EXISTS campaigns_open ON campaigns(status, ends_at);

-- Once, for a database that already has campaigns: the six with the most posts stay open, closing on six
-- different days between one and two weeks from now; the others close now if they have posts, or go back to
-- the queue (draft) if they have none.
WITH open AS (
  SELECT c.id,
         (SELECT COUNT(*) FROM submissions s WHERE s.campaign_id = c.id) AS posts,
         row_number() OVER (ORDER BY (SELECT COUNT(*) FROM submissions s WHERE s.campaign_id = c.id) DESC, c.created_at, c.slug) AS n
  FROM campaigns c
  WHERE c.status = 'active' AND c.ends_at > NOW()
)
UPDATE campaigns c SET
  ends_at = CASE WHEN o.n <= 6 THEN date_trunc('hour', NOW()) + make_interval(days => (ARRAY[14, 12, 11, 9, 8, 7])[o.n]) ELSE NOW() END,
  status  = CASE WHEN o.n <= 6 THEN 'active'::campaign_status
                 WHEN o.posts = 0 THEN 'draft'::campaign_status
                 ELSE 'archived'::campaign_status END
FROM open o
WHERE c.id = o.id;
