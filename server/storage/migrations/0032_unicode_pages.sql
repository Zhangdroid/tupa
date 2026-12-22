-- Skip ASCII-only rows for literal non-ASCII substring searches without
-- copying the search text. A NUL can make SQLite's character length shorter,
-- which only admits extra candidates. instr still checks the full value.
CREATE INDEX unicode_timeline ON records(zone,deleted,occurred DESC,id DESC)
WHERE length(CAST(search AS BLOB)) > length(search);
