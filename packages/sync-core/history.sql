-- The same statements run in each client's private database.
-- A profile is scoped by server, account and app. Time is in Unix milliseconds.
CREATE TABLE IF NOT EXISTS tupa_sync_success_v1 (
  profile TEXT PRIMARY KEY NOT NULL,
  success INTEGER NOT NULL CHECK(success > 0)
);

SELECT success FROM tupa_sync_success_v1 WHERE profile = ?;

INSERT OR REPLACE INTO tupa_sync_success_v1(profile, success) VALUES (?, ?);
