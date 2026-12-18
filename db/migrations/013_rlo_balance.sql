-- In-app $RLO balance: welcome grant, daily check-in reward, flat submission fee.
ALTER TYPE rlo_tx_type ADD VALUE IF NOT EXISTS 'welcome_grant';
ALTER TYPE rlo_tx_type ADD VALUE IF NOT EXISTS 'checkin_reward';
ALTER TYPE rlo_tx_type ADD VALUE IF NOT EXISTS 'submission_fee';

-- One welcome grant per X account and one per wallet (creator).
CREATE TABLE IF NOT EXISTS rlo_welcome_grants (
    platform          social_platform NOT NULL,
    platform_user_id  VARCHAR(128) NOT NULL,
    creator_id        UUID NOT NULL UNIQUE REFERENCES creators(id) ON DELETE CASCADE,
    amount_atto       NUMERIC(38, 0) NOT NULL,
    granted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (platform, platform_user_id)
);

-- One check-in reward per X account per UTC day, whichever wallet it is on.
CREATE TABLE IF NOT EXISTS rlo_checkin_rewards (
    platform          social_platform NOT NULL,
    platform_user_id  VARCHAR(128) NOT NULL,
    utc_day           DATE NOT NULL,
    creator_id        UUID NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
    amount_atto       NUMERIC(38, 0) NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (platform, platform_user_id, utc_day)
);

ALTER TABLE daily_checkins ADD COLUMN IF NOT EXISTS reward_atto NUMERIC(38, 0) NOT NULL DEFAULT 0;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS fee_atto NUMERIC(38, 0) NOT NULL DEFAULT 0;
