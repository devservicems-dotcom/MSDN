-- Uploads multipart R2. Les sessions expirées peuvent être supprimées sans toucher aux fichiers déjà publiés.
CREATE TABLE IF NOT EXISTS training_upload_sessions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  upload_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  expected_parts INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS training_upload_sessions_uid_idx ON training_upload_sessions(uid, expires_at);
CREATE TABLE IF NOT EXISTS training_upload_parts (
  session_id TEXT NOT NULL,
  part_number INTEGER NOT NULL,
  etag TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(session_id, part_number)
);
