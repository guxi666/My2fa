-- Initial schema for CF 2FA Vault
-- Sensitive fields (username, email, password, totpSecret, recoveryCodes, notes)
-- are encrypted with AES-256-GCM before storage in `encrypted_secrets`.

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  issuer TEXT NOT NULL DEFAULT '',
  group_name TEXT NOT NULL DEFAULT '默认分组',
  tags_json TEXT NOT NULL DEFAULT '[]',
  url TEXT NOT NULL DEFAULT '',
  icon_color TEXT NOT NULL DEFAULT '#3b82f6',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  has_totp INTEGER NOT NULL DEFAULT 0,
  totp_digits INTEGER NOT NULL DEFAULT 6,
  totp_period INTEGER NOT NULL DEFAULT 30,
  totp_algorithm TEXT NOT NULL DEFAULT 'SHA1',
  encrypted_secrets TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_accounts_group ON accounts(group_name);
CREATE INDEX IF NOT EXISTS idx_accounts_pinned_updated ON accounts(is_pinned DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT PRIMARY KEY,
  fail_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
