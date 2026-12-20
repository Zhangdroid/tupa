ALTER TABLE blobs ADD COLUMN storage_key TEXT;

CREATE TABLE asset_objects (
  key TEXT PRIMARY KEY,
  zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL,
  pending INTEGER NOT NULL CHECK (pending IN (0, 1))
);
CREATE INDEX asset_object_expiry ON asset_objects(zone, expires);
CREATE UNIQUE INDEX blob_storage_key ON blobs(storage_key);

CREATE TABLE asset_uploads (
  id TEXT PRIMARY KEY,
  zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  hash TEXT NOT NULL,
  size INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  UNIQUE(zone, hash)
);

CREATE TABLE asset_parts (
  upload TEXT NOT NULL REFERENCES asset_uploads(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  hash TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE REFERENCES asset_objects(key),
  PRIMARY KEY(upload, part)
);

CREATE INDEX record_asset ON records(zone, json_extract(doc, '$.payload.assetId'));
CREATE INDEX history_asset ON changes(zone, json_extract(doc, '$.payload.assetId'));

CREATE TRIGGER record_asset_insert BEFORE INSERT ON records
WHEN json_type(new.doc, '$.payload.assetId') = 'text' AND NOT EXISTS (
  SELECT 1 FROM blobs WHERE zone = new.zone AND hash = json_extract(new.doc, '$.payload.assetId')
)
BEGIN
  SELECT RAISE(ABORT, 'missing_asset');
END;

CREATE TRIGGER record_asset_update BEFORE UPDATE OF doc, zone ON records
WHEN json_type(new.doc, '$.payload.assetId') = 'text' AND NOT EXISTS (
  SELECT 1 FROM blobs WHERE zone = new.zone AND hash = json_extract(new.doc, '$.payload.assetId')
)
BEGIN
  SELECT RAISE(ABORT, 'missing_asset');
END;
