CREATE VIRTUAL TABLE record_fts USING fts5(search,content='records',content_rowid='rowid',tokenize='unicode61');
CREATE TRIGGER index_new AFTER INSERT ON records BEGIN
 INSERT INTO record_fts(rowid,search) VALUES(new.rowid,new.search);
END;
CREATE TRIGGER index_changed AFTER UPDATE OF search ON records BEGIN
 INSERT INTO record_fts(record_fts,rowid,search) VALUES('delete',old.rowid,old.search);
 INSERT INTO record_fts(rowid,search) VALUES(new.rowid,new.search);
END;
CREATE TRIGGER index_deleted AFTER DELETE ON records BEGIN
 INSERT INTO record_fts(record_fts,rowid,search) VALUES('delete',old.rowid,old.search);
END;
INSERT INTO record_fts(record_fts) VALUES('rebuild');
