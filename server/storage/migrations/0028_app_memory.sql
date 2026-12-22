-- Existing note and message rules keep their implicit content field.
ALTER TABLE memory_rules ADD COLUMN field TEXT;

DROP TRIGGER personal_add;
DROP TRIGGER personal_refresh;
CREATE TRIGGER personal_add AFTER INSERT ON records WHEN new.deleted=0 BEGIN
  INSERT INTO personal_memories(rule,zone,source,op)
    SELECT id,new.zone,new.id,new.op FROM memory_rules WHERE zone=new.zone AND kind=new.type;
END;
CREATE TRIGGER personal_refresh AFTER UPDATE ON records
WHEN (old.op<>new.op OR old.deleted<>new.deleted)
  AND EXISTS(SELECT 1 FROM memory_rules WHERE zone=old.zone AND kind=old.type) BEGIN
  DELETE FROM personal_memories WHERE zone=old.zone AND source=old.id AND state<>'forgotten';
  INSERT INTO personal_memories(rule,zone,source,op)
    SELECT id,new.zone,new.id,new.op FROM memory_rules WHERE zone=new.zone AND kind=new.type AND new.deleted=0
    AND NOT EXISTS(SELECT 1 FROM personal_memories WHERE zone=new.zone AND source=new.id);
END;

-- A publisher cannot move a user's approval to a different field. Withdrawing
-- the source also removes pending jobs and claims through the rule's FK.
CREATE TRIGGER app_memory_changed AFTER UPDATE OF manifest ON apps BEGIN
  DELETE FROM memory_rules WHERE owner=old.owner AND field IS NOT NULL
    AND kind IN (SELECT key FROM json_each(old.manifest,'$.types'))
    AND NOT EXISTS(SELECT 1 FROM json_each(new.manifest,'$.types') t
      WHERE t.key=memory_rules.kind AND json_extract(t.value,'$.memory')=memory_rules.field);
END;
CREATE TRIGGER app_memory_removed AFTER DELETE ON apps BEGIN
  DELETE FROM memory_rules WHERE owner=old.owner AND field IS NOT NULL
    AND kind IN (SELECT key FROM json_each(old.manifest,'$.types'));
END;
