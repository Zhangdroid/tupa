-- Only trusted server handlers interpret job keys and checkpoints.
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  singleton INTEGER CHECK(singleton=1),
  state TEXT NOT NULL CHECK(state IN ('queued','running','succeeded','failed','cancelled')),
  cursor TEXT NOT NULL DEFAULT '',
  scheduled INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  due INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  UNIQUE(zone,kind,key)
);
CREATE UNIQUE INDEX jobs_exclusive ON jobs(zone,kind,singleton)
  WHERE state IN ('queued','running');
CREATE INDEX jobs_ready ON jobs(kind,due,id) WHERE state IN ('queued','running');
