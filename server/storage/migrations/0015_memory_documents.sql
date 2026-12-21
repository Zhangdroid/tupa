-- Existing search results remain readable until their replacement commits.
-- Never reset a running lease or an exhausted retry budget on upgrade.
ALTER TABLE memory_docs ADD COLUMN index_version INTEGER NOT NULL DEFAULT 1;
INSERT OR IGNORE INTO memory_jobs(zone,id,op)
SELECT d.zone,d.id,d.op FROM memory_docs d
JOIN records r ON r.zone=d.zone AND r.id=d.id AND r.op=d.op
WHERE r.deleted=0 AND (
  r.type IN ('tupa.file','tupa.document')
  OR EXISTS (SELECT 1 FROM memory_parts p WHERE p.zone=d.zone AND p.id=d.id
    AND p.anchor LIKE 'payload.%' AND (length(CAST(p.excerpt AS BLOB))>1200 OR p.anchor LIKE '%:27'))
);
