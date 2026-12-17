ALTER TABLE placements ADD COLUMN coins INTEGER NOT NULL DEFAULT 10 CHECK (coins >= 0);
ALTER TABLE receipts ADD COLUMN completed_day INTEGER CHECK (completed_day >= 0);
ALTER TABLE receipts ADD COLUMN earned_coins INTEGER NOT NULL DEFAULT 0 CHECK (earned_coins >= 0);

-- Old receipts have no play date. Only the first per level earns coins.
UPDATE receipts SET earned_coins = 10 WHERE rowid IN (
  SELECT min(rowid) FROM receipts GROUP BY profile_id, grade, path_id, level_id
);

CREATE TABLE purchases (
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0),
  PRIMARY KEY (child_id, item)
) STRICT;
