-- A derived index only. No links, identities or review decisions are created.
CREATE TABLE entity_key_jobs (
  zone TEXT NOT NULL, type TEXT NOT NULL, id TEXT NOT NULL, op TEXT NOT NULL,
  PRIMARY KEY(zone,type,id),
  FOREIGN KEY(zone,id) REFERENCES records(zone,id) ON DELETE CASCADE
);
CREATE TABLE entity_keys (
  zone TEXT NOT NULL, type TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL,
  is_name INTEGER NOT NULL,
  PRIMARY KEY(zone,type,id,value),
  FOREIGN KEY(zone,id) REFERENCES records(zone,id) ON DELETE CASCADE
);
CREATE INDEX entity_by_key ON entity_keys(zone,type,value,id);

CREATE TRIGGER entity_key_insert AFTER INSERT ON records
WHEN new.deleted=0 AND new.type IN ('tupa.person','tupa.organization','tupa.place','tupa.event')
BEGIN
  INSERT INTO entity_key_jobs(zone,type,id,op) VALUES(new.zone,new.type,new.id,new.op);
END;
CREATE TRIGGER entity_key_change AFTER UPDATE ON records
WHEN old.type IN ('tupa.person','tupa.organization','tupa.place','tupa.event')
BEGIN
  DELETE FROM entity_keys WHERE zone=old.zone AND type=old.type AND id=old.id;
  DELETE FROM entity_key_jobs WHERE zone=old.zone AND type=old.type AND id=old.id;
  INSERT INTO entity_key_jobs(zone,type,id,op)
    SELECT new.zone,new.type,new.id,new.op WHERE new.deleted=0;
END;

INSERT INTO entity_key_jobs(zone,type,id,op)
  SELECT zone,type,id,op FROM records WHERE deleted=0
  AND type IN ('tupa.person','tupa.organization','tupa.place','tupa.event');
