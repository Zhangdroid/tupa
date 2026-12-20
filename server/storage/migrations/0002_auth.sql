ALTER TABLE users ADD COLUMN deleting INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN label TEXT;
ALTER TABLE codes ADD COLUMN user TEXT REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX codes_by_user ON codes(user,kind);
CREATE INDEX codes_by_expiry ON codes(expires);
CREATE INDEX limits_by_expiry ON limits(expires);
CREATE INDEX audit_by_user ON audit(user,seq DESC);

CREATE TRIGGER password_changed AFTER UPDATE OF pass ON users WHEN old.pass != new.pass BEGIN
  DELETE FROM sessions WHERE user=new.id;
  DELETE FROM codes WHERE user=new.id AND kind IN ('reset','verify');
  INSERT INTO audit(user,action,at) VALUES(new.id,'password_updated',CAST(unixepoch('subsec')*1000 AS INTEGER));
END;

CREATE TRIGGER email_verified AFTER UPDATE OF verified ON users WHEN old.verified=0 AND new.verified=1 BEGIN
  DELETE FROM codes WHERE user=new.id AND kind='verify';
  INSERT INTO audit(user,action,at) VALUES(new.id,'email_verified',CAST(unixepoch('subsec')*1000 AS INTEGER));
END;
