-- Only the server feed can order a membership against an offline deletion.
-- For older memberships the first provable snapshot is the one at upgrade.
ALTER TABLE zone_members ADD COLUMN joined_seq INTEGER NOT NULL DEFAULT 0;
UPDATE zone_members SET joined_seq=(
  SELECT coalesce(max(seq),0) FROM changes WHERE zone=zone_members.zone
);

-- Record this inside the membership transaction, including account creation.
CREATE TRIGGER zone_member_feed AFTER INSERT ON zone_members BEGIN
  UPDATE zone_members SET joined_seq=(
    SELECT coalesce(max(seq),0) FROM changes WHERE zone=new.zone
  ) WHERE zone=new.zone AND user=new.user;
END;
