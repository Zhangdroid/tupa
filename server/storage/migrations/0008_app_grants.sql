-- Reuse session expiry, user deletion and credential reset. Existing tokens retain their scopes.
ALTER TABLE sessions ADD COLUMN app_grant TEXT
  CHECK ((scope='evidence' AND zone IS NOT NULL AND app_grant IS NOT NULL AND json_valid(app_grant))
      OR (scope!='evidence' AND app_grant IS NULL));
