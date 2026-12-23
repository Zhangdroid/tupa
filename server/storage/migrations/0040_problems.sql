-- What broke in the apps and the server, the same problem in one row with a count.
-- It names code, never a person, so it belongs to the server and to nobody's zone.
CREATE TABLE problems(
  id TEXT PRIMARY KEY,
  report TEXT NOT NULL,
  first INTEGER NOT NULL,
  last INTEGER NOT NULL,
  count INTEGER NOT NULL
);
