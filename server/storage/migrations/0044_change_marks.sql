-- A restored database can reuse a sequence number for a different edit,
-- even if the client replays the very same operation. Assign the identity
-- when a new history row commits. Preserve existing rows and old exports.
CREATE TABLE change_marks(
  seq INTEGER PRIMARY KEY REFERENCES changes(seq) ON DELETE CASCADE,
  mark TEXT NOT NULL
);
CREATE TRIGGER change_mark AFTER INSERT ON changes BEGIN
  INSERT INTO change_marks(seq,mark) VALUES(new.seq,lower(hex(randomblob(16))));
END;
