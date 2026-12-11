CREATE TABLE pastes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  path       TEXT NOT NULL,
  content    TEXT,
  files      TEXT NOT NULL DEFAULT '[]',
  password   TEXT,
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_pastes_path ON pastes(path);
CREATE INDEX idx_pastes_created ON pastes(created_at);
CREATE INDEX idx_pastes_expires ON pastes(expires_at);
