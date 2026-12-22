-- One small copy of a picture, made by a client. It can be made again from the
-- original at any time and leaves with it. The original is never touched.
CREATE TABLE thumbnails(
  zone TEXT NOT NULL,
  hash TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('image/jpeg','image/png','image/webp')),
  data TEXT NOT NULL,
  PRIMARY KEY(zone,hash),
  FOREIGN KEY(zone,hash) REFERENCES blobs(zone,hash) ON DELETE CASCADE
);
