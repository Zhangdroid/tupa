-- The same file is found again whatever kind it was given, without reading the whole zone.
CREATE INDEX sources ON records(zone,source,deleted,occurred DESC,id DESC)
WHERE source IS NOT NULL;
