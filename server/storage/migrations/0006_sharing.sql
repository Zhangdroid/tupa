CREATE TABLE contacts(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL, invitation TEXT UNIQUE, redeem_by INTEGER NOT NULL, secret TEXT UNIQUE,
  state TEXT NOT NULL CHECK(state IN ('invited','pending','active')),
  proof TEXT, guest_name TEXT, created INTEGER NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX owner_contacts ON contacts(owner,expires);
CREATE TABLE grants(
  contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('view','edit')), expires INTEGER NOT NULL,
  PRIMARY KEY(contact, zone)
);
CREATE INDEX grants_by_zone ON grants(zone);
CREATE TRIGGER restrict_grants BEFORE INSERT ON grants WHEN NOT EXISTS(
  SELECT 1 FROM zones z JOIN spaces s ON s.id=z.space JOIN contacts c ON c.owner=s.owner
  WHERE z.id=new.zone AND c.id=new.contact AND z.name!='Personal'
) BEGIN
  SELECT RAISE(ABORT,'invalid_share_zone');
END;
ALTER TABLE contacts ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0;
