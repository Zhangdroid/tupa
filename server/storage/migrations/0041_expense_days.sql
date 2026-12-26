-- An expense and a payment lie on their own day, not on the day when someone wrote them down.
--
-- Only the place in the order changes, not the record. So this must not count as a new change, which
-- the table of changes refuses for an op that it has, and nothing has to be read again for search.
DROP TRIGGER changed;
DROP TRIGGER memory_update;
UPDATE records SET occurred=coalesce(
  json_extract(doc,'$.payload.purchase.day'),
  json_extract(doc,'$.payload.repayment.day'),
  json_extract(doc,'$.payload.reversal.day'))||'T00:00:00.000Z'
WHERE type IN ('tupa.purchase','tupa.repayment','tupa.repaymentReversal') AND coalesce(
  json_extract(doc,'$.payload.purchase.day'),
  json_extract(doc,'$.payload.repayment.day'),
  json_extract(doc,'$.payload.reversal.day')) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]';
CREATE TRIGGER changed AFTER UPDATE ON records BEGIN
  INSERT INTO changes(zone,id,doc,op) VALUES(new.zone,new.id,new.doc,new.op);
END;
CREATE TRIGGER memory_update AFTER UPDATE ON records BEGIN
  DELETE FROM memory_docs WHERE zone=old.zone AND id=old.id;
  DELETE FROM memory_jobs WHERE zone=old.zone AND id=old.id;
  INSERT INTO memory_jobs(zone,id,op) SELECT new.zone,new.id,new.op WHERE new.deleted=0;
END;
