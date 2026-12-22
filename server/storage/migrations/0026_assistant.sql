-- The assistant inside the apps. Each person chooses a provider and brings a
-- key, which is stored encrypted and never leaves the server again.
CREATE TABLE assistant_settings(
  user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  protocol TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  model TEXT NOT NULL,
  key TEXT,
  updated INTEGER NOT NULL
);

CREATE TABLE assistant_conversations(
  id TEXT PRIMARY KEY,
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX assistant_conversations_by_user ON assistant_conversations(user,updated);

-- Messages are only appended. `body` is what the person sees. `replay` is what
-- the model needs to see again, in the form its provider sent it.
CREATE TABLE assistant_messages(
  id TEXT PRIMARY KEY,
  conversation TEXT NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('user','assistant')),
  state TEXT NOT NULL CHECK(state IN ('running','done','stopped','failed')),
  body TEXT NOT NULL,
  replay TEXT,
  created INTEGER NOT NULL,
  UNIQUE(conversation,seq)
);
