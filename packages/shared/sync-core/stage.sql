-- Native import and copy rehearsal. The driver binds a TEMP table named source(profile, zone, held, body).
-- Run in one transaction against an empty destination. Never edit the original files.
-- Fail the transaction rather than silently treating missing containers as empty.
CREATE TEMP TABLE valid_source (
  valid INTEGER NOT NULL CHECK(valid = 1)
);
INSERT INTO valid_source
SELECT length(profile) > 0 AND length(zone) > 0
  AND json_type(body) IS 'object'
  AND json_type(body, '$.base') IS 'object'
  AND json_type(body, '$.queue') IS 'array'
  AND json_type(body, '$.clock') IS 'text'
  AND json_type(body, '$.cursor') IS 'integer' AND json_extract(body, '$.cursor') >= 0
  AND json_extract(body, '$.cursor') <= 9007199254740991
  AND (json_type(body, '$.checkpoint') IS NULL OR (
    json_extract(body, '$.cursor') > 0
    AND json_type(body, '$.checkpoint') IS 'text'
    AND length(json_extract(body, '$.checkpoint')) = 32
    AND json_extract(body, '$.checkpoint') NOT GLOB '*[^0-9a-f]*'
  ))
  AND (json_type(body, '$.scan') IS NULL OR (
    json_type(body, '$.scan') IS 'integer'
    AND json_extract(body, '$.scan') BETWEEN 0 AND json_extract(body, '$.cursor')
  ))
  AND coalesce(json_type(body, '$.name'), 'text') IN ('text', 'null')
  AND (held = 1 OR coalesce(json_type(body, '$.joined'), 'null') = 'null' OR (
    json_type(body, '$.joined.role') IS 'text'
    AND json_extract(body, '$.joined.role') IN ('view', 'edit')
    AND json_type(body, '$.joined.owner.name') IS 'text'
  ))
  AND coalesce(json_type(body, '$.types'), 'array') = 'array'
  AND coalesce(json_type(body, '$.added'), 'array') = 'array'
  AND NOT EXISTS (SELECT 1 FROM json_each(body, '$.types') WHERE type <> 'text')
  AND NOT EXISTS (SELECT 1 FROM json_each(body, '$.added') WHERE type <> 'text')
  -- json_each returns the unquoted value of a string. Do not turn JSON inside
  -- a string into a valid record or operation when splitting the source.
  AND NOT EXISTS (SELECT 1 FROM json_each(body, '$.queue') WHERE type <> 'object')
  AND (held = 1 OR NOT EXISTS (SELECT 1 FROM json_each(body, '$.base') WHERE type <> 'object'))
  AND coalesce(json_type(body, '$.uploads'), 'array') = 'array'
  AND coalesce(json_type(body, '$.paused'), 'array') = 'array'
  AND NOT EXISTS (SELECT 1 FROM json_each(body, '$.paused') WHERE type <> 'text')
  AND NOT EXISTS (
    SELECT 1 FROM json_tree(body) WHERE typeof(key) = 'text'
    GROUP BY parent, key HAVING count(*) > 1
  )
FROM source;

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
  record TEXT NOT NULL CHECK(
    json_type(record, '$.id') IS 'text' AND json_extract(record, '$.id') IS id
    AND json_type(record, '$.zoneId') IS 'text' AND json_extract(record, '$.zoneId') IS zone
    AND json_type(record, '$.type') IS 'text'
    AND coalesce(json_type(record, '$.source'), 'null') IN ('text', 'null')
    AND json_type(record, '$.schemaVersion') IS 'integer'
    AND json_extract(record, '$.schemaVersion') BETWEEN 1 AND 2147483647
    AND json_type(record, '$.createdAt') IS 'text'
    AND json_type(record, '$.updatedBy') IS 'text'
    AND json_type(record, '$.payload') IS 'object'
    AND json_type(record, '$.clocks') IS 'object'
    AND json_type(record, '$.updatedAt') IS 'text'
    AND json_type(record, '$.deleted') IN ('true', 'false') AND json_type(record, '$.deleted') IS NOT NULL
  ),
  PRIMARY KEY(profile, zone, id),
  FOREIGN KEY(profile, zone) REFERENCES replica
) WITHOUT ROWID;

CREATE TABLE pending (
  profile TEXT NOT NULL,
  zone TEXT NOT NULL,
  position INTEGER NOT NULL,
  op TEXT NOT NULL,
  edit TEXT NOT NULL CHECK(
    json_type(edit, '$.op') IS 'text' AND length(op) > 0 AND json_extract(edit, '$.op') IS op
    AND coalesce(json_type(edit, '$.type'), 'null') IN ('text', 'null')
    AND coalesce(json_type(edit, '$.expected'), 'null') IN ('text', 'null')
    AND coalesce(json_type(edit, '$.deleted'), 'null') IN ('true', 'false', 'null')
    AND json_type(edit, '$.id') IS 'text' AND length(json_extract(edit, '$.id')) > 0
    AND json_type(edit, '$.clock') IS 'text' AND length(json_extract(edit, '$.clock')) > 0
    AND json_type(edit, '$.patch') IS 'object' AND json_type(edit, '$.unset') IS 'array'
  ),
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
  CASE WHEN held THEN json_patch(json_object('clock', json_extract(body, '$.clock')),
       json_object('paused', json_extract(body, '$.paused')))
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

-- SQLite forbids subqueries in CHECK constraints. Inspect the nested values
-- before completing the same transaction as the rest of the import.
INSERT INTO valid_source
SELECT NOT EXISTS (SELECT 1 FROM pending p, json_each(p.edit, '$.unset') u WHERE u.type <> 'text')
  AND NOT EXISTS (SELECT 1 FROM confirmed c, json_each(c.record, '$.clocks') t WHERE t.type <> 'text');
DROP TABLE valid_source;

-- Export a new copy from the current rows, including work added after import.
-- The driver must preserve the held extension. Never replace the input files.
CREATE VIEW rollback_copy AS
SELECT r.profile, r.zone, r.held,
  json_set(
    CASE WHEN r.held THEN json_set(r.metadata, '$.cursor', 0)
         ELSE r.metadata END,
    '$.base', json((SELECT json_group_object(id, json(record)) FROM confirmed
      WHERE profile = r.profile AND zone = r.zone AND r.held = 0)),
    '$.queue', json((SELECT json_group_array(json(edit)) FROM (
      SELECT edit FROM pending WHERE profile = r.profile AND zone = r.zone ORDER BY position
    ))),
    '$.uploads', json((SELECT json_group_array(hash) FROM uploads WHERE profile = r.profile AND zone = r.zone))
  ) AS body
FROM replica AS r;
