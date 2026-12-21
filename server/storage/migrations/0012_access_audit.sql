-- Access belongs to the account that issued the credential. Keep its cursor
-- local to that account so pagination cannot reveal other accounts' activity.
CREATE TABLE access_audit (
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, at INTEGER NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('http','mcp')),
  recipient TEXT NOT NULL CHECK(recipient IN ('evidence','projection','session','read','write')),
  app TEXT, grant_id TEXT, purpose TEXT NOT NULL,
  result TEXT NOT NULL CHECK(result IN ('ok','denied','error')),
  PRIMARY KEY(user,seq)
);
CREATE INDEX access_by_app ON access_audit(user,app,seq);
CREATE INDEX access_by_grant ON access_audit(user,grant_id,seq);
