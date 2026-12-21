-- One-time approval codes, and refresh tokens already exchanged. Only hashes
-- are stored. The live credential itself is an app session.
CREATE TABLE connection_tokens(
  hash TEXT PRIMARY KEY,
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('code','refresh')),
  -- The app credential this token belongs to, shown to the owner as its ID.
  credential TEXT NOT NULL,
  grant_json TEXT CHECK((kind='code')=(grant_json IS NOT NULL)),
  used INTEGER,
  expires INTEGER NOT NULL
);
CREATE INDEX connection_tokens_by_user ON connection_tokens(user);
CREATE INDEX connection_tokens_by_expiry ON connection_tokens(expires);

-- Changing how the owner signs in ends sessions, so it must also end approvals
-- that have not become a session yet.
CREATE TRIGGER invalidate_connections AFTER UPDATE OF pass,auth_epoch ON users BEGIN
  DELETE FROM connection_tokens WHERE user=new.id;
END;
