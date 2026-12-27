-- Add persistent custom groups table so manually created groups survive reloads even when empty

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO groups (id, name, created_at)
VALUES ('default-group', '默认分组', 0);
