-- Time ties are common for imports and day-only journals. Both keys must
-- have the page's direction to read the first page without sorting all ties.
DROP INDEX timeline;
CREATE INDEX timeline ON records(zone,deleted,occurred DESC,id DESC);
CREATE INDEX typed_timeline ON records(zone,type,deleted,occurred DESC,id DESC);

-- A directory cursor orders records by zone and ID, independent of time.
DROP INDEX kinds;
CREATE INDEX kinds ON records(zone,type,deleted,id);
