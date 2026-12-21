-- Widen the target CHECK without disabling foreign keys. No other table
-- references proposals. Copy before installing the audit triggers so that
-- historical decisions and receipts do not generate duplicate events.
CREATE TABLE proposals_next (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  grant_id TEXT NOT NULL, request_id TEXT NOT NULL, app TEXT NOT NULL,
  zone TEXT NOT NULL, record TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('tupa.note','tupa.task','tupa.event','tupa.booking')),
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
CREATE TRIGGER redact_proposals AFTER UPDATE OF deleted ON records
WHEN new.deleted=1 AND new.type IN ('tupa.note','tupa.task','tupa.event','tupa.booking') BEGIN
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

-- A conditional record edit can change zero rows on a race. Check the
-- postconditions in the same SQLite/D1 batch and roll back every prior edit
-- if any decision missed. This view never holds data.
CREATE VIEW proposal_review_guard AS SELECT 1 AS valid WHERE 0;
CREATE TRIGGER proposal_review_incomplete INSTEAD OF INSERT ON proposal_review_guard
WHEN new.valid IS NOT 1 BEGIN
  SELECT RAISE(ABORT,'proposal_conflict');
END;
