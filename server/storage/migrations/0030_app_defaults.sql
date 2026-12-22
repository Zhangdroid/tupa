-- A short-lived marker written only inside a guarded backfill transaction.
-- The app declaration forbids defaults on the approved capture field. Keep
-- saved claims and pending jobs, and do not enroll previously unseen records.
CREATE TABLE app_default_writes(op TEXT PRIMARY KEY);
DROP TRIGGER personal_refresh;
CREATE TRIGGER personal_refresh AFTER UPDATE ON records
WHEN (old.op<>new.op OR old.deleted<>new.deleted)
  AND EXISTS(SELECT 1 FROM memory_rules WHERE zone=old.zone AND kind=old.type)
  AND NOT EXISTS(SELECT 1 FROM app_default_writes WHERE op=new.op) BEGIN
  DELETE FROM personal_memories WHERE zone=old.zone AND source=old.id AND state<>'forgotten';
  INSERT INTO personal_memories(rule,zone,source,op)
    SELECT id,new.zone,new.id,new.op FROM memory_rules WHERE zone=new.zone AND kind=new.type AND new.deleted=0
    AND NOT EXISTS(SELECT 1 FROM personal_memories WHERE zone=new.zone AND source=new.id);
END;

CREATE TRIGGER personal_default_write AFTER UPDATE ON records
WHEN EXISTS(SELECT 1 FROM app_default_writes WHERE op=new.op) BEGIN
  UPDATE personal_memories SET op=new.op
    WHERE zone=old.zone AND source=old.id AND op=old.op;
END;
