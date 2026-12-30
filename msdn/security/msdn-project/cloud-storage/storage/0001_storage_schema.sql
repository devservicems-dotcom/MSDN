CREATE TABLE IF NOT EXISTS storage_clients (
  app_id TEXT PRIMARY KEY,
  worker_name TEXT NOT NULL,
  bucket_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'app' CHECK(role IN ('app','admin')),
  token_hash TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS storage_objects (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  owner_uid TEXT NOT NULL,
  logical_path TEXT NOT NULL,
  bucket_name TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'fallback' CHECK(mode IN ('fallback','mirror')),
  primary_provider TEXT NOT NULL DEFAULT 'unknown',
  primary_ref TEXT,
  primary_status TEXT NOT NULL DEFAULT 'pending_retry' CHECK(primary_status IN ('available','pending_retry','restored','not_applicable')),
  primary_error TEXT,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending_verification' CHECK(sync_status IN ('pending_verification','verified','missing','corrupt','retry_pending','complete')),
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(app_id, owner_uid, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_storage_objects_app_owner ON storage_objects(app_id, owner_uid);
CREATE INDEX IF NOT EXISTS idx_storage_objects_status ON storage_objects(sync_status, primary_status);
CREATE INDEX IF NOT EXISTS idx_storage_objects_created ON storage_objects(created_at DESC);
CREATE TABLE IF NOT EXISTS storage_jobs (
  id TEXT PRIMARY KEY,
  object_id TEXT NOT NULL REFERENCES storage_objects(id) ON DELETE RESTRICT,
  app_id TEXT NOT NULL,
  job_type TEXT NOT NULL CHECK(job_type IN ('retry_primary','verify_r2','repair_reference')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','claimed','completed','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error TEXT,
  claimed_by TEXT,
  claimed_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(object_id, job_type)
);
CREATE INDEX IF NOT EXISTS idx_storage_jobs_pending ON storage_jobs(app_id, status, next_attempt_at);
CREATE TABLE IF NOT EXISTS storage_events (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  object_id TEXT,
  action TEXT NOT NULL,
  provider TEXT,
  status TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_storage_events_created ON storage_events(created_at DESC);
