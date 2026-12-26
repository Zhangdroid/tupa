-- A trip lies on its first day, not on the day when someone began to plan it.
--
-- Only the place in the order changes, not the record. So this must not count as a new change, which
-- the table of changes refuses for an op that it has, and nothing has to be read again for search.
DROP TRIGGER changed;
DROP TRIGGER memory_update;
UPDATE records SET occurred=json_extract(doc,'$.payload.tripV1.startDay')||'T00:00:00.000Z'
WHERE type='tupa.trip' AND json_extract(doc,'$.payload.tripV1.startDay')
  GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]';
CREATE TRIGGER changed AFTER UPDATE ON records BEGIN
  INSERT INTO changes(zone,id,doc,op) VALUES(new.zone,new.id,new.doc,new.op);
END;
CREATE TRIGGER memory_update AFTER UPDATE ON records BEGIN
  DELETE FROM memory_docs WHERE zone=old.zone AND id=old.id;
  DELETE FROM memory_jobs WHERE zone=old.zone AND id=old.id;
  INSERT INTO memory_jobs(zone,id,op) SELECT new.zone,new.id,new.op WHERE new.deleted=0;
END;
