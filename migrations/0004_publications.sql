-- Keep each path and its XP schedule tied to the exact download revision.
CREATE TABLE publications (
  revision INTEGER PRIMARY KEY CHECK (revision > 0),
  digest TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE maps (
  revision INTEGER NOT NULL REFERENCES publications(revision),
  grade INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 6),
  path_id TEXT NOT NULL,
  subject_order INTEGER NOT NULL,
  details TEXT NOT NULL CHECK (json_valid(details)),
  PRIMARY KEY (revision, grade, path_id)
) STRICT;

CREATE TABLE lesson_packages (
  revision INTEGER NOT NULL REFERENCES publications(revision),
  level_id TEXT NOT NULL,
  content TEXT NOT NULL CHECK (json_valid(content)),
  PRIMARY KEY (revision, level_id)
) STRICT;

CREATE TABLE placements (
  revision INTEGER NOT NULL,
  grade INTEGER NOT NULL,
  path_id TEXT NOT NULL,
  level_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position > 0),
  xp INTEGER NOT NULL CHECK (xp > 0),
  PRIMARY KEY (revision, grade, path_id, level_id),
  UNIQUE (revision, grade, path_id, position),
  FOREIGN KEY (revision, grade, path_id) REFERENCES maps(revision, grade, path_id),
  FOREIGN KEY (revision, level_id) REFERENCES lesson_packages(revision, level_id)
) STRICT;

-- Preserve the original ledger, including retries of quizzes completed before publication.
CREATE TABLE receipts (
  profile_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  grade INTEGER NOT NULL,
  path_id TEXT NOT NULL,
  level_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  digest BLOB NOT NULL CHECK (length(digest) = 32),
  first_correct INTEGER NOT NULL,
  total INTEGER NOT NULL CHECK (total > 0 AND first_correct BETWEEN 0 AND total),
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 3),
  earned_xp INTEGER NOT NULL CHECK (earned_xp >= 0),
  level_xp INTEGER NOT NULL CHECK (level_xp >= earned_xp),
  PRIMARY KEY (profile_id, attempt_id),
  FOREIGN KEY (revision, grade, path_id, level_id)
    REFERENCES placements(revision, grade, path_id, level_id)
) STRICT;

CREATE INDEX receipts_by_level ON receipts(profile_id, grade, path_id, level_id, level_xp);
