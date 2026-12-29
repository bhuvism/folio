-- A hospital bill with its settlement letter. Patient data: deleted with its
-- files when it expires, like documents. Results are worked out when shown.
CREATE TABLE claims (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('reading', 'review', 'checking', 'done', 'failed')),
  error TEXT,
  bill_name TEXT NOT NULL,
  letter_name TEXT, -- NULL until the letter is added
  one_file INTEGER NOT NULL DEFAULT 0, -- the bill's file also holds the letter
  bill_result TEXT,
  letter_result TEXT,
  review TEXT, -- what was read at first, then what the person confirmed
  matches TEXT, -- which agreed item each bill line is about
  choices TEXT NOT NULL DEFAULT '{}', -- the person's decisions on single lines
  verdict TEXT,
  consented_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  started_at INTEGER NOT NULL, -- of the current step, to notice one that hangs
  expires_at INTEGER NOT NULL
);
CREATE INDEX claims_by_user ON claims (user_id, created_at DESC);
CREATE INDEX claims_by_expiry ON claims (expires_at);
