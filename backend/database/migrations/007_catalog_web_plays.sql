CREATE TABLE IF NOT EXISTS catalog_web_plays (
  track_id UUID NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  day DATE NOT NULL DEFAULT current_date,
  plays INTEGER NOT NULL DEFAULT 0 CHECK (plays >= 0),
  PRIMARY KEY (track_id, day)
);
CREATE INDEX IF NOT EXISTS catalog_web_plays_day ON catalog_web_plays (day);
