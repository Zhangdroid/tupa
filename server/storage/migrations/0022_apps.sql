-- An owner's installed declarations. They describe record types and requested
-- access. They contain no code and grant nothing without a credential.
CREATE TABLE apps(
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app TEXT NOT NULL,
  manifest TEXT NOT NULL CHECK(json_valid(manifest)),
  installed INTEGER NOT NULL, updated INTEGER NOT NULL,
  PRIMARY KEY(owner,app)
);

-- Reuse session expiry, password reset and account deletion, as for app_grant.
ALTER TABLE sessions ADD COLUMN app_access TEXT CHECK (
  (scope='app' AND zone IS NOT NULL AND app_access IS NOT NULL AND json_valid(app_access))
  OR (scope!='app' AND app_access IS NULL)
);

-- An app follows only its own record types. Without this index each poll would
-- walk every change that other types made after its cursor.
CREATE INDEX feed_by_type ON changes(zone,json_extract(doc,'$.type'),seq);

-- Widen the recipient CHECK. No other table references access_audit.
CREATE TABLE access_audit_next (
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, at INTEGER NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('http','mcp')),
  recipient TEXT NOT NULL CHECK(recipient IN ('evidence','projection','session','read','write','app')),
  app TEXT, grant_id TEXT, purpose TEXT NOT NULL,
  result TEXT NOT NULL CHECK(result IN ('ok','denied','error')),
  PRIMARY KEY(user,seq)
);
INSERT INTO access_audit_next(user,seq,at,source,recipient,app,grant_id,purpose,result)
SELECT user,seq,at,source,recipient,app,grant_id,purpose,result FROM access_audit;
DROP TABLE access_audit;
ALTER TABLE access_audit_next RENAME TO access_audit;
CREATE INDEX access_by_app ON access_audit(user,app,seq);
CREATE INDEX access_by_grant ON access_audit(user,grant_id,seq);

-- Declared types can accept proposals. Copy before installing the audit
-- triggers so that historical decisions do not generate duplicate events.
CREATE TABLE proposals_next (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  grant_id TEXT NOT NULL, request_id TEXT NOT NULL, app TEXT NOT NULL,
  zone TEXT NOT NULL, record TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type NOT LIKE 'tupa.%'
    OR type IN ('tupa.note','tupa.task','tupa.event','tupa.booking')),
  fields TEXT NOT NULL CHECK(json_valid(fields)),
  patch TEXT CHECK(patch IS NULL OR json_valid(patch)),
  expected_op TEXT NOT NULL, applied_op TEXT, undo_op TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected','undone')),
  created INTEGER NOT NULL, decided INTEGER, undone INTEGER,
  UNIQUE(grant_id,request_id),
  FOREIGN KEY(zone,record) REFERENCES records(zone,id) ON DELETE CASCADE
);
INSERT INTO proposals_next(id,owner,grant_id,request_id,app,zone,record,type,fields,patch,
  expected_op,applied_op,undo_op,state,created,decided,undone)
SELECT id,owner,grant_id,request_id,app,zone,record,type,fields,patch,
  expected_op,applied_op,undo_op,state,created,decided,undone FROM proposals;
DROP TRIGGER redact_proposals;
DROP TABLE proposals;
ALTER TABLE proposals_next RENAME TO proposals;
CREATE INDEX proposal_history ON proposals(owner,id);
CREATE INDEX proposals_by_record ON proposals(zone,record);

-- A restore must never reactivate a deleted target's credentials or drafts.
CREATE TRIGGER redact_proposals AFTER UPDATE OF deleted ON records WHEN new.deleted=1 BEGIN
  DELETE FROM sessions WHERE scope='proposal' AND zone=new.zone
    AND json_extract(proposal,'$.recordId')=new.id;
  UPDATE proposals SET patch=NULL WHERE zone=new.zone AND record=new.id;
END;
CREATE TRIGGER proposal_submitted AFTER INSERT ON proposals BEGIN
  INSERT INTO audit(user,action,at,device)
    VALUES(new.owner,'proposal_submitted',new.created,new.id);
END;
CREATE TRIGGER proposal_reviewed AFTER UPDATE OF state ON proposals WHEN old.state<>new.state BEGIN
  INSERT INTO audit(user,action,at,device)
    VALUES(new.owner,'proposal_'||new.state,coalesce(new.undone,new.decided),new.id);
END;
