CREATE TABLE installation (singleton INTEGER PRIMARY KEY CHECK(singleton=1), initialized INTEGER NOT NULL);
INSERT INTO installation SELECT 1,1 WHERE EXISTS(SELECT 1 FROM users);
CREATE TRIGGER remember_setup AFTER INSERT ON users BEGIN
  INSERT OR IGNORE INTO installation VALUES (1,1);
END;
ALTER TABLE users ADD COLUMN require_key INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN auth_epoch INTEGER NOT NULL DEFAULT 0;
CREATE TABLE passkeys(
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL, counter INTEGER NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX passkeys_by_user ON passkeys(user);
CREATE TABLE ceremonies(
  token TEXT PRIMARY KEY, kind TEXT NOT NULL, challenge TEXT NOT NULL,
  user TEXT REFERENCES users(id) ON DELETE CASCADE, epoch INTEGER, session_hash TEXT,
  device TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX expired_ceremonies ON ceremonies(expires);
CREATE TABLE recovery_codes(
  hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
);
CREATE TRIGGER invalidate_ceremonies AFTER UPDATE OF pass,auth_epoch ON users BEGIN
  DELETE FROM ceremonies WHERE user=new.id;
  DELETE FROM sessions WHERE user=new.id;
  DELETE FROM codes WHERE user=new.id AND kind='reset';
END;
CREATE TRIGGER password_epoch AFTER UPDATE OF pass ON users WHEN old.pass!=new.pass BEGIN
  UPDATE users SET auth_epoch=auth_epoch+1 WHERE id=new.id;
END;
ALTER TABLE users ADD COLUMN security_action TEXT;
CREATE TRIGGER key_removed AFTER DELETE ON passkeys BEGIN
  UPDATE users SET auth_epoch=auth_epoch+1 WHERE id=old.user;
END;
