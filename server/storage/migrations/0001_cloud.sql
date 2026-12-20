PRAGMA foreign_keys=ON;
CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass TEXT NOT NULL,name TEXT NOT NULL,verified INTEGER DEFAULT 0,admin INTEGER DEFAULT 0,quota INTEGER NOT NULL,created INTEGER NOT NULL);
CREATE TABLE spaces(id TEXT PRIMARY KEY,owner TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE zones(id TEXT PRIMARY KEY,space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,name TEXT NOT NULL, UNIQUE(space,name));
CREATE TABLE sessions(token TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, device TEXT NOT NULL, refresh TEXT UNIQUE, expires INTEGER NOT NULL, until_ms INTEGER NOT NULL,scope TEXT NOT NULL,zone TEXT REFERENCES zones(id) ON DELETE CASCADE,created INTEGER NOT NULL, cursor INTEGER DEFAULT 0);
CREATE INDEX by_user ON sessions(user);
CREATE TABLE codes(hash TEXT PRIMARY KEY,kind TEXT NOT NULL,email TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,action TEXT NOT NULL,at INTEGER NOT NULL,device TEXT);
CREATE TABLE records(zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,id TEXT NOT NULL,type TEXT NOT NULL,doc TEXT NOT NULL, op TEXT NOT NULL,stamp TEXT NOT NULL,occurred TEXT NOT NULL,deleted INTEGER NOT NULL,search TEXT NOT NULL,source TEXT,PRIMARY KEY(zone,id),UNIQUE(zone,type,source));
CREATE INDEX timeline ON records(zone,deleted,occurred DESC,id);
CREATE INDEX kinds ON records(zone,type,deleted);
CREATE TABLE changes(seq INTEGER PRIMARY KEY AUTOINCREMENT,zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,id TEXT NOT NULL,doc TEXT NOT NULL,op TEXT NOT NULL,UNIQUE(zone,op));
CREATE INDEX feed ON changes(zone,seq);
CREATE INDEX history ON changes(zone,id,seq);
CREATE INDEX forward_link ON records(zone,json_extract(doc,'$.payload.from')) WHERE type='tupa.relation';
CREATE INDEX reverse_link ON records(zone,json_extract(doc,'$.payload.to')) WHERE type='tupa.relation';
CREATE TRIGGER inserted AFTER INSERT ON records BEGIN
  INSERT INTO changes(zone,id,doc,op) VALUES(new.zone,new.id,new.doc,new.op);
END;
CREATE TRIGGER changed AFTER UPDATE ON records BEGIN
  INSERT INTO changes(zone,id,doc,op) VALUES(new.zone,new.id,new.doc,new.op);
END;
CREATE TABLE blobs(zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,hash TEXT NOT NULL,size INTEGER NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(zone,hash));
CREATE TABLE downloads(token TEXT PRIMARY KEY,zone TEXT NOT NULL,hash TEXT NOT NULL,expires INTEGER NOT NULL,FOREIGN KEY(zone,hash) REFERENCES blobs(zone,hash) ON DELETE CASCADE);
CREATE TABLE chunks(zone TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,id TEXT NOT NULL,part INTEGER NOT NULL,hash TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(zone,id,part),FOREIGN KEY(zone,hash) REFERENCES blobs(zone,hash) ON DELETE CASCADE);

