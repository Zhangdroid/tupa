-- Owner-private. Never write claims, model names or approvals to a zone feed.
CREATE TABLE memory_rules(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  model TEXT NOT NULL CHECK(json_valid(model)), backfill INTEGER NOT NULL,
  UNIQUE(zone,kind), UNIQUE(id,zone)
);
CREATE TABLE personal_memories(
  rule TEXT NOT NULL, zone TEXT NOT NULL, source TEXT NOT NULL, op TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL DEFAULT 0, lease TEXT, id TEXT UNIQUE,
  claim TEXT, quote TEXT, saved INTEGER,
  PRIMARY KEY(rule,source),
  FOREIGN KEY(rule,zone) REFERENCES memory_rules(id,zone) ON DELETE CASCADE,
  FOREIGN KEY(zone,source) REFERENCES records(zone,id) ON DELETE CASCADE
);
CREATE INDEX personal_ready ON personal_memories(due) WHERE state='pending';
CREATE INDEX personal_source ON personal_memories(zone,source);
CREATE INDEX personal_page ON personal_memories(rule,id) WHERE state='saved';

CREATE TRIGGER memory_rule_backfill AFTER INSERT ON memory_rules WHEN new.backfill=1 BEGIN
  INSERT INTO personal_memories(rule,zone,source,op)
    SELECT new.id,new.zone,id,op FROM records WHERE zone=new.zone AND type=new.kind AND deleted=0;
END;
CREATE TRIGGER personal_add AFTER INSERT ON records
WHEN new.deleted=0 AND new.type IN ('tupa.note','tupa.message') BEGIN
  INSERT INTO personal_memories(rule,zone,source,op)
    SELECT id,new.zone,new.id,new.op FROM memory_rules WHERE zone=new.zone AND kind=new.type;
END;
CREATE TRIGGER personal_refresh AFTER UPDATE ON records
WHEN old.type IN ('tupa.note','tupa.message') AND (old.op<>new.op OR old.deleted<>new.deleted) BEGIN
  DELETE FROM personal_memories WHERE zone=old.zone AND source=old.id AND state<>'forgotten';
  INSERT INTO personal_memories(rule,zone,source,op)
    SELECT id,new.zone,new.id,new.op FROM memory_rules WHERE zone=new.zone AND kind=new.type AND new.deleted=0
    AND NOT EXISTS(SELECT 1 FROM personal_memories WHERE zone=new.zone AND source=new.id);
END;
