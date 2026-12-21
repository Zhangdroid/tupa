-- An account-private opt-out survives record edits and soft deletion.
CREATE TABLE identity_isolation(
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  zone TEXT NOT NULL, person TEXT NOT NULL,
  PRIMARY KEY(owner,zone,person),
  FOREIGN KEY(zone,person) REFERENCES records(zone,id) ON DELETE CASCADE
);
CREATE INDEX identity_contact ON records(zone,json_extract(doc,'$.payload.email'))
  WHERE type='tupa.contact' AND deleted=0;
