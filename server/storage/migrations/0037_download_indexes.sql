-- Expire links in one zone without scanning the links of all other accounts.
CREATE INDEX downloads_by_expiry ON downloads(zone,expires);
-- Deleting a blob invalidates its own links via the foreign key.
CREATE INDEX downloads_by_asset ON downloads(zone,hash);
