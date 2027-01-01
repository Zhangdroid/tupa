-- Executed by both native clients. Each section is one prepared statement.
-- A connection belongs to a single server, account and app. No shared app container.
-- @configure
PRAGMA foreign_keys = ON;
-- @beginWrite
BEGIN IMMEDIATE;
-- @commit
COMMIT;
-- @rollback
ROLLBACK;
-- @version
PRAGMA user_version;
-- @empty
SELECT NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table');
-- @createOwner
CREATE TABLE owner (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  profile TEXT NOT NULL, device TEXT NOT NULL, generation INTEGER NOT NULL
);
-- @register
INSERT INTO owner VALUES (1, ?, ?, 0);
-- @generation
SELECT generation FROM owner WHERE profile = ? AND device = ?;
-- @advance
UPDATE owner SET generation = generation + 1 WHERE singleton = 1;
-- @createSource
CREATE TEMP TABLE source(profile TEXT, zone TEXT PRIMARY KEY, held INTEGER, body TEXT);
-- @stage
INSERT INTO source VALUES (?, ?, ?, ?);
-- @createArchive
CREATE TABLE archive (name TEXT PRIMARY KEY, digest TEXT NOT NULL);
-- @remember
INSERT INTO archive VALUES (?, ?);
-- @digest
SELECT digest FROM archive WHERE name = ?;
-- @finish
PRAGMA user_version = 1;
-- @verify
SELECT body FROM rollback_copy WHERE profile = ?;
-- @active
SELECT zone, body FROM rollback_copy WHERE profile = ? AND held = 0;
-- @locked
SELECT body FROM rollback_copy WHERE profile = ? AND zone = ? AND held = 1;
-- @state
SELECT held FROM replica WHERE profile = ? AND zone = ?;
-- @clearBase
DELETE FROM confirmed WHERE profile = ? AND zone = ?;
-- @hold
UPDATE replica SET held = 1, metadata = json_remove(metadata,
  '$.joined', '$.name', '$.cursor', '$.checkpoint', '$.scan', '$.added', '$.types')
WHERE profile = ? AND zone = ?;
-- @resume
UPDATE replica SET held = 0, metadata = json_set(metadata, '$.cursor', 0, '$.joined', json(?))
WHERE profile = ? AND zone = ?;
-- @metadata
INSERT INTO replica(profile,zone,held,metadata)
SELECT profile, zone, 0, json_remove(body, '$.queue', '$.base', '$.uploads')
FROM source WHERE true ON CONFLICT(profile,zone) DO UPDATE SET metadata = excluded.metadata;
-- @writeBase
INSERT OR REPLACE INTO confirmed
SELECT s.profile, s.zone, item.key, item.value FROM source s, json_each(s.body, '$.base') item;
-- @clearQueue
DELETE FROM pending WHERE profile = ? AND zone = ?;
-- @writeQueue
INSERT INTO pending SELECT s.profile, s.zone, CAST(? AS INTEGER) + item.key, json_extract(item.value, '$.op'), item.value
FROM source s, json_each(s.body, '$.queue') item;
-- @clearUploads
DELETE FROM uploads WHERE profile = ? AND zone = ?;
-- @writeUploads
INSERT INTO uploads SELECT s.profile, s.zone, item.value
FROM source s, json_each(s.body, '$.uploads') item;
