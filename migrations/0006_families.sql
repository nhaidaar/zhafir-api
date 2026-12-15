CREATE TABLE families (
  parent_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  pin_hash BLOB NOT NULL CHECK (length(pin_hash) = 32)
) STRICT;

CREATE TABLE children (
  id TEXT PRIMARY KEY,
  parent_id TEXT NOT NULL REFERENCES families(parent_id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  grade INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 6),
  avatar TEXT NOT NULL CHECK (avatar IN ('bird','orange','sprout','earth')),
  companion TEXT NOT NULL CHECK (companion IN ('rubi','bilu','luna')),
  consented_at TEXT NOT NULL
) STRICT;

CREATE INDEX children_by_parent ON children(parent_id);

-- Existing receipts include unowned pre-auth demo rows, so old profile_id values have no FK.
CREATE TRIGGER remove_child_data AFTER DELETE ON children BEGIN
  DELETE FROM receipts WHERE profile_id=OLD.id;
  DELETE FROM session WHERE userId=OLD.parent_id
    AND NOT EXISTS (SELECT 1 FROM children WHERE parent_id=OLD.parent_id);
END;
