-- Edits that an assistant suggests and the owner accepts or undoes as a whole.
-- `writes` holds the record edits until they are applied, then only which
-- operation changed which record. Previous values stay in the change feed.
CREATE TABLE change_sets(
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app TEXT NOT NULL,
  -- The credential that suggested it. NULL when the owner's own session did.
  grant_id TEXT, client TEXT,
  -- No foreign key, because applying a set can create its zone.
  zone TEXT NOT NULL, zone_name TEXT,
  title TEXT NOT NULL,
  items TEXT NOT NULL CHECK(json_valid(items)),
  writes TEXT NOT NULL CHECK(json_valid(writes)),
  state TEXT NOT NULL DEFAULT 'proposed' CHECK(state IN ('proposed','applied','dismissed','undone')),
  created INTEGER NOT NULL, expires INTEGER NOT NULL, decided INTEGER, undone INTEGER
);
CREATE INDEX change_sets_by_owner ON change_sets(owner,id);
CREATE INDEX change_sets_by_zone ON change_sets(zone);
CREATE INDEX change_sets_by_expiry ON change_sets(expires) WHERE state='proposed';

CREATE TRIGGER forget_change_sets AFTER DELETE ON zones BEGIN
  DELETE FROM change_sets WHERE zone=old.id;
END;
CREATE TRIGGER change_set_decided AFTER UPDATE OF state ON change_sets WHEN old.state<>new.state BEGIN
  INSERT INTO audit(user,action,at,device)
    VALUES(new.owner,'change_set_'||new.state,coalesce(new.undone,new.decided),new.id);
END;

-- An assertion inside a batch. It holds no data. If the credential, the set or
-- the zone changed since the edits were prepared, nothing in the batch is kept.
CREATE VIEW change_set_guard AS SELECT 1 AS valid WHERE 0;
CREATE TRIGGER change_set_stale INSTEAD OF INSERT ON change_set_guard WHEN new.valid IS NOT 1 BEGIN
  SELECT RAISE(ABORT,'change_set_stale');
END;
