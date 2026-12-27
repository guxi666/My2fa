-- Optional D1 override for admin username, PBKDF2-hashed password, and session token_version
-- Deleting this row safely falls back to ADMIN_USERNAME / ADMIN_PASSWORD secrets without losing vault data.

CREATE TABLE IF NOT EXISTS admin_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  username TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
