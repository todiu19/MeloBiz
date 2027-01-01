BEGIN;
CREATE TABLE IF NOT EXISTS personal_playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS personal_lists_owner ON personal_playlists(owner_id, created_at);
CREATE TABLE IF NOT EXISTS personal_playlist_tracks (
  playlist_id UUID NOT NULL REFERENCES personal_playlists(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK(position > 0),
  PRIMARY KEY(playlist_id,track_id),
  UNIQUE(playlist_id,position)
);
ALTER TABLE catalog_staff DROP CONSTRAINT IF EXISTS catalog_staff_role_check;
ALTER TABLE catalog_staff ADD CONSTRAINT catalog_staff_role_check CHECK(role IN ('admin','editor','viewer','artist'));
ALTER TABLE artists ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES app_users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS artist_account ON artists(account_id);
ALTER TABLE catalog_web_plays ADD COLUMN IF NOT EXISTS seconds_played BIGINT NOT NULL DEFAULT 0 CHECK(seconds_played>=0);
COMMIT;
