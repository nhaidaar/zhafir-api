CREATE TABLE attempts (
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
  FOREIGN KEY (grade, path_id, level_id) REFERENCES levels(grade, path_id, id),
  FOREIGN KEY (level_id, revision) REFERENCES quizzes(level_id, revision)
) STRICT;

CREATE INDEX attempts_by_level ON attempts(profile_id, grade, path_id, level_id, level_xp);
