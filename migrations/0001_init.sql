CREATE TABLE users (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL UNIQUE, -- identity provider's stable id
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'done', 'failed')),
  error TEXT,
  result TEXT,
  consented_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX documents_by_user ON documents (user_id, created_at DESC);
CREATE INDEX documents_by_expiry ON documents (expires_at);

-- Counted apart from documents, so deleting one does not give quota back.
CREATE TABLE daily_usage (
  day TEXT NOT NULL,
  scope TEXT NOT NULL, -- a user id, or '*' for everyone
  uploads INTEGER NOT NULL,
  PRIMARY KEY (day, scope)
);
