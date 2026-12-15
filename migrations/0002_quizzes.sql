CREATE TABLE quizzes (
  level_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  draw_count INTEGER NOT NULL CHECK (draw_count > 0),
  duration_ms INTEGER CHECK (duration_ms > 0),
  questions TEXT NOT NULL CHECK (json_valid(questions) AND json_array_length(questions) >= draw_count),
  PRIMARY KEY (level_id, revision)
) STRICT;
