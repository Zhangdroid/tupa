-- A login keeps its public identifier across access and refresh rotation.
-- Session IDs are independent of the client-provided device string and secrets.
ALTER TABLE sessions ADD COLUMN session_id TEXT;
UPDATE sessions SET session_id=lower(hex(randomblob(16))) WHERE scope='session';
CREATE UNIQUE INDEX login_session_id ON sessions(session_id) WHERE scope='session';
CREATE TRIGGER assign_login_session AFTER INSERT ON sessions
WHEN new.scope='session' AND new.session_id IS NULL BEGIN
  UPDATE sessions SET session_id=lower(hex(randomblob(16))) WHERE token=new.token;
END;
