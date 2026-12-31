-- Ví dụ dùng WAV tổng hợp trên máy. Thay các giá trị bên dưới khi thêm bài mới.
-- Bài và playlist sẽ xuất hiện trên API công khai khi chạy thành công.
DO $$
DECLARE
  song_slug text := 'demo-piano-01';
  song_title text := 'Piano Demo 01';
  audio_url text := 'http://localhost:3001/music/piano_01.wav';
  seconds_total integer := 6;
  energy_level integer := 2;
  tempo numeric := NULL;
  owner_name text := 'Mẫu tổng hợp nội bộ';
  scope_text text := 'Kiểm thử cục bộ';
  artist_slug text := 'melobiz-demo';
  artist_name text := 'MeloBiz Demo';
  genre_slug text := 'piano';
  genre_name text := 'Piano';
  list_slug text := 'demo-piano';
  list_name text := 'Piano Demo';
  song_uuid uuid;
  list_uuid uuid;
BEGIN
  INSERT INTO artists (slug, name) VALUES (artist_slug, artist_name)
    ON CONFLICT (slug) DO NOTHING;
  INSERT INTO genres (slug, name) VALUES (genre_slug, genre_name)
    ON CONFLICT (slug) DO NOTHING;

  INSERT INTO tracks (slug, title, storage_key, duration_seconds, energy, bpm,
                      rights_owner, license_scope, is_active, published_at)
    VALUES (song_slug, song_title, audio_url, seconds_total, energy_level, tempo,
            owner_name, scope_text, true, now())
    RETURNING id INTO song_uuid;

  INSERT INTO track_artists (track_id, artist_id)
    SELECT song_uuid, id FROM artists WHERE slug = artist_slug;
  INSERT INTO track_genres (track_id, genre_id)
    SELECT song_uuid, id FROM genres WHERE slug = genre_slug;

  INSERT INTO playlists (slug, name, business_id, is_public, is_active)
    VALUES (list_slug, list_name, NULL, true, true)
    ON CONFLICT (slug) WHERE business_id IS NULL DO NOTHING;
  SELECT id INTO STRICT list_uuid FROM playlists
    WHERE slug = list_slug AND business_id IS NULL AND is_public AND is_active;

  INSERT INTO playlist_tracks (playlist_id, track_id, position)
    SELECT list_uuid, song_uuid, COALESCE(MAX(position), 0) + 1
    FROM playlist_tracks WHERE playlist_id = list_uuid;
END $$;
