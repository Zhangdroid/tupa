-- Everyone has one look: a face or a photo, in their account and in every trip. The server brings a
-- change from either place to the others. `changed` is when the account got the look it has, and
-- `turn` counts what may still have to be brought along, up to `done`.
CREATE TABLE user_looks(
  user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  changed INTEGER NOT NULL DEFAULT 0,
  turn INTEGER NOT NULL DEFAULT 1,
  done INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX looks_to_bring ON user_looks(due) WHERE turn<>done;

INSERT INTO user_looks(user,changed) SELECT u.id,coalesce(
  (SELECT updated FROM user_settings WHERE user=u.id AND key='face'),
  (SELECT updated FROM user_photos WHERE user=u.id),0
) FROM users u;

-- A photo behind a face is not the look. A person who is leaving has no row in `users` any more when these run.
CREATE TRIGGER look_face_added AFTER INSERT ON user_settings WHEN new.key='face' BEGIN
  INSERT INTO user_looks(user,changed) SELECT id,new.updated FROM users WHERE id=new.user
  ON CONFLICT(user) DO UPDATE SET changed=max(excluded.changed,changed+1),turn=turn+1,attempts=0,due=0;
END;
CREATE TRIGGER look_face_changed AFTER UPDATE ON user_settings
WHEN new.key='face' AND new.value<>old.value BEGIN
  INSERT INTO user_looks(user,changed) SELECT id,new.updated FROM users WHERE id=new.user
  ON CONFLICT(user) DO UPDATE SET changed=max(excluded.changed,changed+1),turn=turn+1,attempts=0,due=0;
END;
CREATE TRIGGER look_face_removed AFTER DELETE ON user_settings WHEN old.key='face' BEGIN
  INSERT INTO user_looks(user,changed)
    SELECT id,CAST(unixepoch('subsec')*1000 AS INTEGER) FROM users WHERE id=old.user
  ON CONFLICT(user) DO UPDATE SET changed=max(excluded.changed,changed+1),turn=turn+1,attempts=0,due=0;
END;
CREATE TRIGGER look_photo_added AFTER INSERT ON user_photos WHEN NOT EXISTS(SELECT 1 FROM user_settings WHERE user=new.user AND key='face') BEGIN
  INSERT INTO user_looks(user,changed) SELECT id,new.updated FROM users WHERE id=new.user
  ON CONFLICT(user) DO UPDATE SET changed=max(excluded.changed,changed+1),turn=turn+1,attempts=0,due=0;
END;
CREATE TRIGGER look_photo_changed AFTER UPDATE ON user_photos
WHEN new.id<>old.id AND NOT EXISTS(SELECT 1 FROM user_settings WHERE user=new.user AND key='face') BEGIN
  INSERT INTO user_looks(user,changed) SELECT id,new.updated FROM users WHERE id=new.user
  ON CONFLICT(user) DO UPDATE SET changed=max(excluded.changed,changed+1),turn=turn+1,attempts=0,due=0;
END;
CREATE TRIGGER look_photo_removed AFTER DELETE ON user_photos WHEN NOT EXISTS(SELECT 1 FROM user_settings WHERE user=old.user AND key='face') BEGIN
  INSERT INTO user_looks(user,changed)
    SELECT id,CAST(unixepoch('subsec')*1000 AS INTEGER) FROM users WHERE id=old.user
  ON CONFLICT(user) DO UPDATE SET changed=max(excluded.changed,changed+1),turn=turn+1,attempts=0,due=0;
END;

-- Someone in a trip got another look, joined or was added. Without an account they may be the owner.
CREATE TRIGGER look_in_trip_added AFTER INSERT ON records
WHEN new.type='tupa.participant' AND new.deleted=0 BEGIN
  INSERT INTO user_looks(user) SELECT u.id FROM zones z JOIN spaces s ON s.id=z.space
    JOIN users u ON u.id=coalesce(json_extract(new.doc,'$.payload.member'),s.owner) WHERE z.id=new.zone
  ON CONFLICT(user) DO UPDATE SET turn=turn+1,attempts=0,due=0;
END;
CREATE TRIGGER look_in_trip_changed AFTER UPDATE ON records
WHEN new.type='tupa.participant' AND new.deleted=0 BEGIN
  INSERT INTO user_looks(user) SELECT u.id FROM zones z JOIN spaces s ON s.id=z.space
    JOIN users u ON u.id=coalesce(json_extract(new.doc,'$.payload.member'),s.owner) WHERE z.id=new.zone
  ON CONFLICT(user) DO UPDATE SET turn=turn+1,attempts=0,due=0;
END;
