-- A device sign-in outlives access tokens and is shared by the apps on one
-- device. Its refresh column holds the digest of a device key that does not
-- rotate. The access tokens issued from it point back to it, so ending the
-- sign-in ends all of them.
ALTER TABLE sessions ADD COLUMN parent TEXT REFERENCES sessions(token) ON DELETE CASCADE;
CREATE INDEX sessions_by_parent ON sessions(parent) WHERE parent IS NOT NULL;
