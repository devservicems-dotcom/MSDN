-- Growth Engine Telegram scheduling and explicit manual approval.
-- Apply manually with Wrangler only after review; this migration was not executed.
ALTER TABLE growth_social_campaigns ADD COLUMN approved_at INTEGER;
ALTER TABLE growth_social_campaigns ADD COLUMN scheduled_at INTEGER;
ALTER TABLE growth_social_campaigns ADD COLUMN sent_at INTEGER;
ALTER TABLE growth_social_campaigns ADD COLUMN telegram_message_id TEXT;
ALTER TABLE growth_social_campaigns ADD COLUMN last_error TEXT;
ALTER TABLE growth_social_campaigns ADD COLUMN updated_at INTEGER;

ALTER TABLE growth_articles ADD COLUMN approved_at INTEGER;
ALTER TABLE growth_articles ADD COLUMN scheduled_at INTEGER;
ALTER TABLE growth_articles ADD COLUMN last_error TEXT;

CREATE INDEX IF NOT EXISTS growth_social_due_idx
  ON growth_social_campaigns(status, approved_at, scheduled_at);
CREATE INDEX IF NOT EXISTS growth_articles_due_idx
  ON growth_articles(status, approved_at, scheduled_at);
