-- All states are scoped to the account and a pinned, independent repository.
-- The change feed and the durable plan are the work list. No network work on writes.
CREATE TABLE copy_plans (
  owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  rules TEXT NOT NULL
);
CREATE TABLE copy_runs (
  repository TEXT NOT NULL,
  zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  state TEXT NOT NULL,
  at INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  cursor INTEGER NOT NULL,
  PRIMARY KEY(repository,zone)
);
CREATE TABLE copy_receipts (
  repository TEXT NOT NULL,
  zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  op TEXT NOT NULL,
  verified INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  PRIMARY KEY(repository,zone,id)
);
