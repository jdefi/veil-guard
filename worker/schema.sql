CREATE TABLE IF NOT EXISTS credentials (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  secret TEXT NOT NULL,
  allowlist TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS share_links (
  link_id TEXT PRIMARY KEY,
  credential_id TEXT,
  domain TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  call_budget INTEGER NOT NULL,
  calls_used INTEGER NOT NULL DEFAULT 0,
  delegated_did TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  result TEXT NOT NULL,
  reason TEXT,
  domain TEXT,
  did TEXT,
  redacted INTEGER DEFAULT 0,
  ts INTEGER NOT NULL
);
