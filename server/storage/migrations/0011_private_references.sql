-- Account-private pointers. Never put the source or its grant in the shared zone feed.
CREATE TABLE private_references(
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  zone TEXT NOT NULL, entity TEXT NOT NULL,
  grant_token TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,
  source_zone TEXT NOT NULL, source_id TEXT NOT NULL,
  ref TEXT NOT NULL CHECK(json_valid(ref)), digest TEXT NOT NULL,
  CHECK(zone <> source_zone),
  FOREIGN KEY(zone,entity) REFERENCES records(zone,id) ON DELETE CASCADE,
  FOREIGN KEY(source_zone,source_id) REFERENCES records(zone,id) ON DELETE CASCADE,
  UNIQUE(owner,zone,entity,grant_token,digest)
);
CREATE INDEX private_reference_page ON private_references(owner,zone,entity,id);
CREATE INDEX private_reference_target ON private_references(zone,entity);
CREATE INDEX private_reference_source ON private_references(source_zone,source_id);
CREATE INDEX private_reference_grant ON private_references(grant_token);
CREATE TRIGGER private_reference_invalidation AFTER UPDATE OF op,deleted ON records
WHEN NEW.deleted=1 OR NEW.op<>OLD.op BEGIN
  DELETE FROM private_references WHERE source_zone=NEW.zone AND source_id=NEW.id;
  DELETE FROM private_references WHERE NEW.deleted=1 AND zone=NEW.zone AND entity=NEW.id;
END;
