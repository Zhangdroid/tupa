-- What a person said when asked whether the model that the server brings along may receive what they
-- ask. It counts for that company alone. Without a row nobody has asked them yet, and nothing goes there.
CREATE TABLE assistant_agreements(
  user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  host TEXT NOT NULL,
  agreed INTEGER NOT NULL CHECK(agreed IN (0,1)),
  updated INTEGER NOT NULL
);
