-- Private, disposable comparison metadata. No projected values or credentials.
CREATE TABLE projection_heads (
  grant_id TEXT PRIMARY KEY REFERENCES projection_grants(id) ON DELETE CASCADE,
  generation INTEGER NOT NULL,
  writer TEXT NOT NULL
);
CREATE TABLE projection_index (
  grant_id TEXT NOT NULL REFERENCES projection_heads(grant_id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  key TEXT NOT NULL,
  revision TEXT NOT NULL,
  PRIMARY KEY (grant_id, source),
  UNIQUE (grant_id, key)
);
CREATE INDEX visits_by_place ON records(zone,json_extract(doc,'$.payload.visit.placeId'))
  WHERE type='tupa.visit';
CREATE INDEX highlights_by_book ON records(zone,json_extract(doc,'$.payload.highlight.bookId'))
  WHERE type='tupa.highlight';
