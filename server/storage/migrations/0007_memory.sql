-- All derived data is disposable. An edit invalidates the previous projection in the write transaction.
CREATE TABLE memory_jobs (
  zone TEXT NOT NULL, id TEXT NOT NULL, op TEXT NOT NULL,
  lease TEXT, due INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(zone,id), FOREIGN KEY(zone,id) REFERENCES records(zone,id) ON DELETE CASCADE
);
CREATE INDEX memory_ready ON memory_jobs(due) WHERE attempts < 4;

CREATE TABLE memory_docs (
  zone TEXT NOT NULL, id TEXT NOT NULL, op TEXT NOT NULL, series TEXT,
  changed INTEGER NOT NULL, start INTEGER, status TEXT, details TEXT NOT NULL,
  PRIMARY KEY(zone,id), FOREIGN KEY(zone,id) REFERENCES records(zone,id) ON DELETE CASCADE
);
CREATE INDEX memory_events ON memory_docs(zone,start);
CREATE INDEX memory_series ON memory_docs(zone,series,changed DESC) WHERE series IS NOT NULL;

CREATE TABLE memory_parts (
  part_id INTEGER PRIMARY KEY AUTOINCREMENT,
  zone TEXT NOT NULL, id TEXT NOT NULL, anchor TEXT NOT NULL,
  excerpt TEXT NOT NULL, terms TEXT NOT NULL, model TEXT, vector TEXT,
  UNIQUE(zone,id,anchor), FOREIGN KEY(zone,id) REFERENCES memory_docs(zone,id) ON DELETE CASCADE
);
CREATE INDEX memory_space ON memory_parts(zone,model) WHERE vector IS NOT NULL;
CREATE VIRTUAL TABLE memory_fts USING fts5(terms,content='memory_parts',content_rowid='rowid');
CREATE TRIGGER memory_added AFTER INSERT ON memory_parts BEGIN
  INSERT INTO memory_fts(rowid,terms) VALUES(new.rowid,new.terms);
END;
CREATE TRIGGER memory_removed AFTER DELETE ON memory_parts BEGIN
  INSERT INTO memory_fts(memory_fts,rowid,terms) VALUES('delete',old.rowid,old.terms);
END;

CREATE TRIGGER memory_insert AFTER INSERT ON records WHEN new.deleted=0 BEGIN
  INSERT INTO memory_jobs(zone,id,op) VALUES(new.zone,new.id,new.op);
END;
CREATE TRIGGER memory_update AFTER UPDATE ON records BEGIN
  DELETE FROM memory_docs WHERE zone=old.zone AND id=old.id;
  DELETE FROM memory_jobs WHERE zone=old.zone AND id=old.id;
  INSERT INTO memory_jobs(zone,id,op) SELECT new.zone,new.id,new.op WHERE new.deleted=0;
END;
INSERT INTO memory_jobs(zone,id,op) SELECT zone,id,op FROM records WHERE deleted=0;
