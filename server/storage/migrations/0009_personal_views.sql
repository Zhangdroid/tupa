CREATE INDEX payments_by_purchase ON records(zone,json_extract(doc,'$.payload.repayment.purchaseId'))
  WHERE type='tupa.repayment';

-- Participants are persistent zone records. Neither identity nor delegation
-- travels with the portable zone archive.
CREATE TABLE participant_bindings(
  id TEXT PRIMARY KEY, zone TEXT NOT NULL, participant TEXT NOT NULL,
  subject TEXT REFERENCES users(id) ON DELETE CASCADE,
  contact TEXT, challenge TEXT, proof TEXT, deadline INTEGER,
  FOREIGN KEY(zone,participant) REFERENCES records(zone,id) ON DELETE CASCADE,
  FOREIGN KEY(contact,zone) REFERENCES grants(contact,zone) ON DELETE CASCADE,
  UNIQUE(zone,participant), UNIQUE(zone,subject), UNIQUE(zone,contact),
  CHECK ((subject IS NULL AND contact IS NOT NULL AND challenge IS NOT NULL AND deadline IS NOT NULL)
      OR (subject IS NOT NULL AND challenge IS NULL AND deadline IS NULL))
);
CREATE TRIGGER unbind_removed_participant AFTER UPDATE OF deleted ON records
WHEN new.type='tupa.participant' AND new.deleted=1 BEGIN
  DELETE FROM participant_bindings WHERE zone=new.zone AND participant=new.id;
END;
CREATE TABLE projection_policies(
  zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL, PRIMARY KEY(zone,purpose)
);
-- A private namespace survives grant rotation, but never grants access by itself.
CREATE TABLE projection_namespaces(
  seed TEXT PRIMARY KEY, zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  participant TEXT NOT NULL, subject TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app TEXT NOT NULL, purpose TEXT NOT NULL,
  UNIQUE(zone,participant,subject,app,purpose)
);
CREATE TABLE projection_grants(
  id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE,
  binding TEXT NOT NULL REFERENCES participant_bindings(id) ON DELETE CASCADE,
  namespace TEXT NOT NULL REFERENCES projection_namespaces(seed) ON DELETE CASCADE,
  zone TEXT NOT NULL, purpose TEXT NOT NULL, expires INTEGER NOT NULL,
  FOREIGN KEY(zone,purpose) REFERENCES projection_policies(zone,purpose) ON DELETE CASCADE
);
CREATE INDEX projections_by_binding ON projection_grants(binding);
CREATE TRIGGER revoke_personal_views AFTER UPDATE OF pass,auth_epoch ON users BEGIN
  DELETE FROM projection_grants WHERE binding IN (SELECT id FROM participant_bindings WHERE subject=new.id);
END;
CREATE VIEW active_bindings AS
 SELECT b.id,b.zone,b.subject,b.participant,b.contact,s.owner,
   CASE WHEN b.contact IS NULL THEN NULL ELSE min(c.expires,g.expires) END AS until_ms
 FROM participant_bindings b
 JOIN records r ON r.zone=b.zone AND r.id=b.participant AND r.type='tupa.participant' AND r.deleted=0
 JOIN zones z ON z.id=b.zone JOIN spaces s ON s.id=z.space
 JOIN users owner ON owner.id=s.owner AND owner.deleting=0
 JOIN users member ON member.id=b.subject AND member.deleting=0
 LEFT JOIN contacts c ON c.id=b.contact AND c.owner=s.owner
 LEFT JOIN grants g ON g.zone=b.zone AND g.contact=b.contact
 WHERE (b.contact IS NULL AND s.owner=b.subject)
    OR (b.contact IS NOT NULL AND c.state='active' AND c.temporary=0 AND min(c.expires,g.expires)>unixepoch('subsec')*1000);

-- Shortening membership must also shorten grants permanently. Extending
-- membership later cannot revive a credential whose access has ended.
CREATE TRIGGER cap_delegations AFTER UPDATE OF expires ON grants WHEN new.expires<old.expires BEGIN
  UPDATE projection_grants SET expires=min(expires,new.expires) WHERE binding IN (
    SELECT id FROM participant_bindings WHERE zone=new.zone AND contact=new.contact
  );
END;
