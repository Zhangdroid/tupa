-- People with an account on this server who may use a zone of someone else.
-- Contacts and grants stay for guests, who have no account here.
CREATE TABLE zone_invites(
  id TEXT PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,
  zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('view','edit')),
  label TEXT NOT NULL, app TEXT NOT NULL, record TEXT NOT NULL,
  created INTEGER NOT NULL, expires INTEGER NOT NULL,
  -- Everyone who ever came in through it. Leaving does not free a place, or one
  -- link could make any number of accounts.
  joined INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX zone_invites_by_zone ON zone_invites(zone);

CREATE TABLE zone_members(
  zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('view','edit')),
  app TEXT NOT NULL,
  -- The record that stands for the zone. Only the owner can delete it.
  record TEXT NOT NULL,
  -- No foreign key, because a membership outlives its invitation.
  invite TEXT NOT NULL, joined INTEGER NOT NULL,
  PRIMARY KEY(zone,user)
);
CREATE INDEX zone_members_by_user ON zone_members(user);
CREATE INDEX zone_members_by_invite ON zone_members(invite);

CREATE TRIGGER restrict_zone_members BEFORE INSERT ON zone_members WHEN EXISTS(
  SELECT 1 FROM zones z JOIN spaces s ON s.id=z.space
  WHERE z.id=new.zone AND (z.name='Personal' OR s.owner=new.user)
) BEGIN
  SELECT RAISE(ABORT,'invalid_member_zone');
END;
CREATE TRIGGER restrict_zone_invites BEFORE INSERT ON zone_invites WHEN EXISTS(
  SELECT 1 FROM zones WHERE id=new.zone AND name='Personal'
) BEGIN
  SELECT RAISE(ABORT,'invalid_member_zone');
END;

CREATE TRIGGER zone_member_joined AFTER INSERT ON zone_members BEGIN
  UPDATE zone_invites SET joined=joined+1 WHERE id=new.invite;
  INSERT INTO audit(user,action,at,device)
    SELECT s.owner,'member_joined',new.joined,new.user
    FROM zones z JOIN spaces s ON s.id=z.space WHERE z.id=new.zone;
END;
