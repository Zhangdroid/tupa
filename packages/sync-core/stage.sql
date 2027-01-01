-- Copy rehearsal only. The driver binds a TEMP table named source(profile, zone, held, body).
-- Run in one transaction against an empty destination. Never edit the original files.
CREATE TABLE replica (
  profile TEXT NOT NULL,
  zone TEXT NOT NULL,
  held INTEGER NOT NULL CHECK(held IN (0, 1)),
  metadata TEXT NOT NULL CHECK(json_valid(metadata)),
  PRIMARY KEY(profile, zone)
) WITHOUT ROWID;

CREATE TABLE confirmed (
  profile TEXT NOT NULL,
  zone TEXT NOT NULL,
  id TEXT NOT NULL,
  record TEXT NOT NULL CHECK(json_extract(record, '$.id') IS id AND json_extract(record, '$.zoneId') IS zone),
  PRIMARY KEY(profile, zone, id),
  FOREIGN KEY(profile, zone) REFERENCES replica
) WITHOUT ROWID;

CREATE TABLE pending (
  profile TEXT NOT NULL,
  zone TEXT NOT NULL,
  position INTEGER NOT NULL,
  op TEXT NOT NULL,
  edit TEXT NOT NULL CHECK(json_valid(edit)),
  PRIMARY KEY(profile, zone, position),
  UNIQUE(profile, zone, op),
  FOREIGN KEY(profile, zone) REFERENCES replica
) WITHOUT ROWID;

CREATE TABLE uploads (
  profile TEXT NOT NULL,
  zone TEXT NOT NULL,
  hash TEXT NOT NULL CHECK(length(hash) = 64 AND hash NOT GLOB '*[^0-9a-f]*'),
  PRIMARY KEY(profile, zone, hash),
  FOREIGN KEY(profile, zone) REFERENCES replica
) WITHOUT ROWID;

-- A crash after renaming a zone to .held may leave its old base and role inside.
-- Never import that base, its cursor, its role or the name as active data.
INSERT INTO replica
SELECT profile, zone, held,
  CASE WHEN held THEN json_object('clock', json_extract(body, '$.clock'))
       ELSE json_remove(body, '$.queue', '$.base', '$.uploads') END
FROM source;

INSERT INTO confirmed
SELECT s.profile, s.zone, item.key, item.value
FROM source AS s, json_each(s.body, '$.base') AS item WHERE s.held = 0;

INSERT INTO pending
SELECT s.profile, s.zone, item.key, json_extract(item.value, '$.op'), item.value
FROM source AS s, json_each(s.body, '$.queue') AS item;

INSERT INTO uploads
SELECT s.profile, s.zone, item.value
FROM source AS s, json_each(s.body, '$.uploads') AS item;
