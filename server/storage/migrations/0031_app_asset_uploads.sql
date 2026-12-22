-- A visible digest is not a capability. Only a verified upload creates proof
-- for this installation, zone and explicitly approved custom record type.
CREATE TABLE app_asset_uploads (
  owner TEXT NOT NULL, app TEXT NOT NULL, zone TEXT NOT NULL,
  hash TEXT NOT NULL, type TEXT NOT NULL,
  PRIMARY KEY(owner,app,zone,hash,type),
  FOREIGN KEY(owner,app) REFERENCES apps(owner,app) ON DELETE CASCADE,
  FOREIGN KEY(zone,hash) REFERENCES blobs(zone,hash) ON DELETE CASCADE
);
CREATE INDEX app_asset_blob ON app_asset_uploads(zone,hash);
CREATE TRIGGER app_asset_removed AFTER UPDATE OF manifest ON apps BEGIN
  DELETE FROM app_asset_uploads WHERE owner=old.owner AND app=old.app
    AND NOT EXISTS(SELECT 1 FROM json_each(new.manifest,'$.types') t
      WHERE t.key=app_asset_uploads.type AND json_extract(t.value,'$.attachments')=1);
END;
