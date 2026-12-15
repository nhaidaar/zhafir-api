CREATE TABLE subjects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  art TEXT NOT NULL,
  position INTEGER NOT NULL UNIQUE CHECK (position > 0)
) STRICT;

CREATE TABLE paths (
  grade INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 6),
  id TEXT NOT NULL,
  subject_id TEXT NOT NULL REFERENCES subjects(id),
  topic TEXT,
  PRIMARY KEY (grade, id)
) STRICT;

CREATE TABLE levels (
  grade INTEGER NOT NULL,
  path_id TEXT NOT NULL,
  id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position > 0),
  title TEXT NOT NULL,
  art TEXT NOT NULL,
  xp INTEGER NOT NULL CHECK (xp > 0),
  PRIMARY KEY (grade, path_id, id),
  UNIQUE (grade, path_id, position),
  FOREIGN KEY (grade, path_id) REFERENCES paths(grade, id)
) STRICT;
