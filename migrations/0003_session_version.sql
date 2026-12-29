-- Goes up at sign-out, which ends every session started before it.
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
