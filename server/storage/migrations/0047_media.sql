-- Provider upload IDs are transient. The user's verified input parts survive a provider change.
CREATE TABLE asset_assemblies(
  upload TEXT PRIMARY KEY REFERENCES asset_uploads(id) ON DELETE CASCADE,
  key TEXT NOT NULL UNIQUE REFERENCES asset_objects(key),
  state TEXT NOT NULL,
  lease TEXT NOT NULL,
  until_ms INTEGER NOT NULL
);

-- Keep the authenticated block boundaries for seeking, including after a restore to another host.
CREATE TABLE asset_blocks(
  zone TEXT NOT NULL,
  hash TEXT NOT NULL,
  part INTEGER NOT NULL,
  digest TEXT NOT NULL,
  PRIMARY KEY(zone,hash,part),
  FOREIGN KEY(zone,hash) REFERENCES blobs(zone,hash) ON DELETE CASCADE
);

CREATE TRIGGER remember_asset_blocks AFTER INSERT ON blobs WHEN new.size > 33554432
BEGIN
  INSERT INTO asset_blocks(zone,hash,part,digest)
    SELECT new.zone,new.hash,p.part,p.hash FROM asset_uploads u JOIN asset_parts p ON p.upload=u.id
    WHERE u.zone=new.zone AND u.hash=new.hash;
END;
