import { importedKey } from "../services/r2-import.js";
import { coverName, streamObject } from "../services/r2.js";
import { Router, type Request, type Response } from "express";
import { query } from "../config/database.js";

import { createRateLimiter } from "../middleware/security.middleware.js";
import { audioDir, audioName, audioUrl } from "../services/catalog-audio.js";

export const catalogRouter = Router();

catalogRouter.get("/covers/:name", async (req, res) => {
  const name = req.params.name;
  const source = importedKey(name, "covers");
  if (!source && !coverName.test(name)) return res.sendStatus(404);
  const found = await query(
    "SELECT 1 FROM tracks WHERE artwork_url=$1 AND is_active",
    ["/catalog/covers/" + name],
  );
  if (!found.rowCount) return res.sendStatus(404);
  return streamObject(req, res, source ?? "covers/" + name);
});

catalogRouter.get("/audio/:name", async (req, res) => {
  const name = req.params.name;
  const source = importedKey(name, "music");
  if (!source && !audioName.test(name)) return res.sendStatus(404);
  const found = await query(
    "SELECT storage_key FROM tracks WHERE storage_key IN ($1,$2) AND is_active",
    ["local:" + name, "r2:" + name],
  );
  if (!found.rowCount) return res.sendStatus(404);
  if (found.rows[0]?.storage_key === "r2:" + name)
    return streamObject(req, res, source ?? "music/" + name);
  if (source) return res.sendStatus(404);
  res.sendFile(name, {
    root: audioDir,
    cacheControl: false,
    headers: { "Cache-Control": "no-store" },
  });
});

// Aggregate web playback separately from device history. No listener identifiers are stored.
catalogRouter.post(
  "/tracks/:slug/play",
  createRateLimiter({
    keyPrefix: "catalog-play",
    max: 30,
    windowSeconds: 60,
    message: "Quá nhiều lượt phát.",
  }),
  async (req, res) => {
    const seconds = req.body?.seconds ?? 0;
    const play = req.body?.continuation === true ? 0 : 1;
    if (
      !Number.isInteger(seconds) ||
      seconds < 0 ||
      seconds > 30 ||
      (!play && !seconds)
    )
      return res.sendStatus(400);
    const result = await query(
      `INSERT INTO catalog_web_plays(track_id,plays,seconds_played)
    SELECT id,$2,$3 FROM tracks WHERE slug=$1 AND is_active
    ON CONFLICT (track_id,day) DO UPDATE SET plays=catalog_web_plays.plays+EXCLUDED.plays,seconds_played=catalog_web_plays.seconds_played+EXCLUDED.seconds_played`,
      [req.params.slug, play, seconds],
    );
    res.sendStatus(result.rowCount ? 204 : 404);
  },
);

interface TrackRow {
  id: string;
  slug: string;
  title: string;
  duration_seconds: number;
  storage_key: string;
  artwork_url: string | null;
  artist_name: string | null;
  genre_name: string | null;
  energy: number | null;
  mood: string | null;
}

interface PlaylistRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  mood: string | null;
  artwork_url: string | null;
  track_ids: string[];
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function energyMood(energy: number | null): string {
  if (energy === null || energy <= 2) return "Thư giãn";
  if (energy === 3) return "Ấm áp";
  if (energy === 4) return "Tươi sáng";
  return "Năng lượng";
}

catalogRouter.get("/tracks", async (_request: Request, response: Response) => {
  const result = await query<TrackRow>(
    `
      SELECT
        t.id,
        t.slug,
        t.title,
        t.duration_seconds,
        t.storage_key,
        t.artwork_url,
        t.energy, t.metadata->>'mood' AS mood,
        (
          SELECT a.name
          FROM track_artists ta
          JOIN artists a ON a.id = ta.artist_id
          WHERE ta.track_id = t.id
          ORDER BY ta.sort_order ASC
          LIMIT 1
        ) AS artist_name,
        (
          SELECT g.name
          FROM track_genres tg
          JOIN genres g ON g.id = tg.genre_id
          WHERE tg.track_id = t.id
          ORDER BY g.id
          LIMIT 1
        ) AS genre_name
      FROM tracks t
      WHERE t.is_active = true
      ORDER BY t.published_at DESC NULLS LAST, t.created_at DESC

    `,
  );

  response.set("Cache-Control", "no-cache");
  response.json({
    success: true,
    data: result.rows.map((row) => ({
      id: row.slug || row.id,
      title: row.title,
      artist: row.artist_name ?? "",
      duration: formatDuration(row.duration_seconds),
      durationSeconds: row.duration_seconds,
      genre: row.genre_name ?? "Ambient",
      mood: row.mood || energyMood(row.energy),
      artworkUrl: row.artwork_url,
      audioUrl: audioUrl(row.storage_key),
    })),
  });
});

catalogRouter.get(
  "/playlists",
  async (_request: Request, response: Response) => {
    const result = await query<PlaylistRow>(
      `
      SELECT
        p.id,
        p.slug,
        p.name,
        p.description,
        p.mood,
        p.artwork_url,
        COALESCE(
          array_agg(t.slug ORDER BY pt.position) FILTER (WHERE t.slug IS NOT NULL),
          ARRAY[]::text[]
        ) AS track_ids
      FROM playlists p
      LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
      LEFT JOIN tracks t ON t.id = pt.track_id AND t.is_active = true
      WHERE p.business_id IS NULL
        AND p.is_public = true
        AND p.is_active = true
      GROUP BY p.id, p.slug, p.name, p.description, p.mood, p.artwork_url
      ORDER BY p.created_at DESC

    `,
    );

    response.set("Cache-Control", "no-cache");
    response.json({
      success: true,
      data: result.rows.map((row) => ({
        id: row.slug || row.id,
        title: row.name,
        subtitle: `${row.mood || "Tuyển chọn"} · ${row.track_ids.length} bài`,
        description: row.description,
        trackIds: row.track_ids,
        artworkUrl: row.artwork_url,
      })),
    });
  },
);
