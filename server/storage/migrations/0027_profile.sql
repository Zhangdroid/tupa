-- What a person chose for all of their apps, such as a language or dark colors.
CREATE TABLE user_settings(
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY(user,key)
);

-- One small photo of the person. It lives here and not in a zone, so it takes
-- no storage quota, is never shared with a zone and leaves with the account.
CREATE TABLE user_photos(
  user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('image/jpeg','image/png','image/webp')),
  data TEXT NOT NULL,
  updated INTEGER NOT NULL
);
