-- Comptage privé des visiteurs uniques par navigateur, sans IP ni empreinte appareil.
CREATE TABLE IF NOT EXISTS growth_visitors (
  visitor_id TEXT PRIMARY KEY,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  first_path TEXT NOT NULL,
  source TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS growth_visitors_last_seen_idx ON growth_visitors(last_seen_at DESC);
