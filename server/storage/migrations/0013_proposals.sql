-- A proposal credential has no account or record permissions. Reuse session
-- expiry, password reset, sign-in policy changes and account deletion.
ALTER TABLE sessions ADD COLUMN proposal TEXT CHECK (
  (scope='proposal' AND zone IS NOT NULL AND proposal IS NOT NULL AND json_valid(proposal))
  OR (scope!='proposal' AND proposal IS NULL)
);
CREATE UNIQUE INDEX proposal_credential ON sessions(user,device) WHERE scope='proposal';
CREATE INDEX proposal_target ON sessions(zone,json_extract(proposal,'$.recordId')) WHERE scope='proposal';

-- Only the proposed fields are stored. The previous values come from the
-- existing change snapshot, identified by the operation the owner reviewed.
CREATE TABLE proposals (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  grant_id TEXT NOT NULL, request_id TEXT NOT NULL, app TEXT NOT NULL,
  zone TEXT NOT NULL, record TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('tupa.note','tupa.task')),
  fields TEXT NOT NULL CHECK(json_valid(fields)),
  patch TEXT CHECK(patch IS NULL OR json_valid(patch)),
  expected_op TEXT NOT NULL, applied_op TEXT, undo_op TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected','undone')),
  created INTEGER NOT NULL, decided INTEGER, undone INTEGER,
  UNIQUE(grant_id,request_id),
  FOREIGN KEY(zone,record) REFERENCES records(zone,id) ON DELETE CASCADE
);
CREATE INDEX proposal_history ON proposals(owner,id);
CREATE INDEX proposals_by_record ON proposals(zone,record);

-- A restore must never reactivate a deleted target's credentials or drafts.
CREATE TRIGGER redact_proposals AFTER UPDATE OF deleted ON records
WHEN new.deleted=1 AND new.type IN ('tupa.note','tupa.task') BEGIN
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
