import { importedKey } from "./r2-import.js";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "../config/database.js";
import {
  audioUrl,
  CatalogError,
  discardUpload,
  storeAudio,
  storeCover,
} from "./catalog-audio.js";

export function field(
  value: unknown,
  label: string,
  max = 180,
  required = true,
) {
  const text = typeof value === "string" ? value.trim() : "";
  if ((required && !text) || text.length > max)
    throw new CatalogError(label + " không hợp lệ.");
  return text;
}

export function uuid(value: unknown) {
  const id = field(value, "ID");
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
    throw new CatalogError("ID không hợp lệ.");
  return id;
}

function url(value: unknown) {
  const text = field(value, "URL", 2048, false);
  if (!text) return null;
  if (
    !URL.canParse(text) ||
    !/^https?:\/\//i.test(text) ||
    /[\s"'<>()]/.test(text)
  )
    throw new CatalogError("Nhập liên kết HTTP hoặc HTTPS hợp lệ.");
  return text;
}

function slug(name: string) {
  return (
    name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80) || "music"
  );
}

export const primaryArtist =
  "(SELECT artist_id FROM track_artists WHERE track_id=t.id ORDER BY sort_order,artist_id LIMIT 1)";
export async function catalogData(scope: string | null = null) {
  const [tracks, lists, history] = await Promise.all([
    query(
      `SELECT t.id,t.title,t.slug,CASE WHEN t.metadata ? 'pendingR2' THEN 0 ELSE t.duration_seconds END AS "durationSeconds",t.storage_key,
      t.artwork_url AS "artworkUrl", t.rights_owner AS "rightsOwner",t.license_scope AS "licenseScope",
      t.energy,t.bpm::float,t.is_active AS active,t.metadata->>'mood' AS mood,
      t.metadata->>'deletedAt' AS "deletedAt", t.created_at AS "createdAt",
      ${primaryArtist} AS "artistId",
      (SELECT a.name FROM artists a JOIN track_artists x ON x.artist_id=a.id
       WHERE x.track_id=t.id ORDER BY x.sort_order,a.id LIMIT 1) AS artist,
      (SELECT g.name FROM genres g JOIN track_genres x ON x.genre_id=g.id
       WHERE x.track_id=t.id ORDER BY g.id LIMIT 1) AS genre,
      ((SELECT coalesce(sum(h.seconds_played),0) FROM play_history h WHERE h.track_id=t.id) +
       (SELECT coalesce(sum(w.seconds_played),0) FROM catalog_web_plays w WHERE w.track_id=t.id))::float AS "listenedSeconds",
      ((SELECT count(*) FROM play_history h WHERE h.track_id=t.id) +
       (SELECT coalesce(sum(plays),0) FROM catalog_web_plays w WHERE w.track_id=t.id))::int AS plays
      FROM tracks t WHERE $1::uuid IS NULL OR ${primaryArtist}=$1 ORDER BY t.created_at DESC`,
      [scope],
    ),
    scope
      ? { rows: [] }
      : query(`SELECT p.id,p.name,p.description,p.is_public AS public,p.mood,
      ARRAY(SELECT x.track_id FROM playlist_tracks x WHERE x.playlist_id=p.id ORDER BY x.position) AS "trackIds"
      FROM playlists p WHERE p.business_id IS NULL AND p.is_active ORDER BY p.created_at DESC`),
    scope
      ? { rows: [] }
      : query(`SELECT day::text, sum(plays)::int AS plays FROM (
      SELECT started_at::date AS day,count(*) AS plays FROM play_history
      WHERE started_at >= current_date - 6 GROUP BY 1
      UNION ALL SELECT day,plays FROM catalog_web_plays WHERE day >= current_date - 6
    ) counts GROUP BY day ORDER BY day`),
  ]);
  return {
    tracks: tracks.rows.map(({ storage_key, ...track }) => ({
      ...track,
      audioUrl: audioUrl(storage_key),
    })),
    playlists: lists.rows,
    history: history.rows,
  };
}

// Preserve additional credits and tags when changing the first displayed value.
async function setCredit(
  db: PoolClient,
  trackId: string,
  type: "artist" | "genre",
  name: string,
  artistId?: string,
) {
  const table = type + "s";
  const join = "track_" + table;
  const column = type + "_id";
  const artist = type === "artist";
  const previous = (
    await db.query(
      `SELECT m.id,m.name ${artist ? ",x.role,x.sort_order" : ""}
    FROM ${table} m JOIN ${join} x ON m.id=x.${column} WHERE x.track_id=$1
    ORDER BY ${artist ? "x.sort_order," : ""}m.id LIMIT 1`,
      [trackId],
    )
  ).rows[0];
  let id = artistId;
  if (!artist) {
    if (previous?.name === name) return;
    id =
      (
        await db.query(
          "SELECT id FROM genres WHERE lower(name)=lower($1) LIMIT 1",
          [name],
        )
      ).rows[0]?.id ??
      (
        await db.query(
          "INSERT INTO genres(name,slug) VALUES($1,$2) RETURNING id",
          [name, slug(name) + "-" + randomUUID()],
        )
      ).rows[0].id;
  }
  if (previous?.id === id) return;
  if (previous) {
    await db.query(
      `DELETE FROM ${join} WHERE track_id=$1 AND ${column}=$2 ${artist ? "AND role=$3" : ""}`,
      artist ? [trackId, previous.id, previous.role] : [trackId, previous.id],
    );
  }
  if (!id) return;
  if (artist) {
    await db.query(
      `INSERT INTO track_artists(track_id,artist_id,role,sort_order)
      VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
      [trackId, id, previous?.role ?? "primary", previous?.sort_order ?? 0],
    );
  } else {
    await db.query(
      "INSERT INTO track_genres(track_id,genre_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [trackId, id],
    );
  }
}

export async function saveTrack(body: Record<string, unknown>, id?: string) {
  const title = field(body.title, "Tên bài hát");
  const artistId = body.artistId ? uuid(body.artistId) : undefined;
  const genre = field(body.genre, "Thể loại");
  const seconds = Number(body.durationSeconds);
  const energy = Number(body.energy);
  const bpm = body.bpm ? Number(body.bpm) : null;
  if (
    !Number.isInteger(seconds) ||
    seconds < 1 ||
    seconds > 86400 ||
    !Number.isInteger(energy) ||
    energy < 1 ||
    energy > 5 ||
    (bpm !== null && !(bpm > 0 && bpm <= 999)) ||
    typeof body.active !== "boolean"
  )
    throw new CatalogError(
      "Kiểm tra thời lượng, năng lượng, BPM và trạng thái.",
    );
  const values = [
    title,
    seconds,
    field(body.rightsOwner, "Chủ sở hữu"),
    field(body.licenseScope, "Phạm vi quyền", 1000),
    energy,
    bpm,
    body.keepCover === true ? null : url(body.artworkUrl),
    body.active,
    field(body.mood, "Cảm xúc", 100, false),
  ];
  const selected = field(body.r2Cover, "Ảnh R2", 1500, false);
  if (
    selected &&
    (!selected.startsWith("/catalog/covers/") ||
      !importedKey(selected.slice(16), "covers"))
  )
    throw new CatalogError("Ảnh R2 không hợp lệ.");
  const uploaded = body.audioBase64
    ? await storeAudio(
        field(body.fileName, "Tên tệp", 255),
        field(body.audioBase64, "Dữ liệu nhạc", 21 * 1024 * 1024),
      )
    : null;
  let oldKey: string | undefined;
  let cover: string | undefined, oldCover: string | undefined;
  try {
    if (body.coverBase64)
      cover = await storeCover(
        field(body.coverBase64, "Ảnh bìa", 4 * 1024 * 1024),
      );
    await withTransaction(async (db) => {
      if (id) {
        const previous = await db.query(
          "SELECT storage_key, artwork_url FROM tracks WHERE id=$1 AND NOT (metadata ? 'deletedAt') FOR UPDATE",
          [id],
        );
        if (!previous.rowCount)
          throw new CatalogError("Không tìm thấy bài hát.", 404);
        oldKey = previous.rows[0].storage_key;
        oldCover = previous.rows[0].artwork_url;
        if (body.keepCover === true) values[6] = oldCover ?? null;
      }
      if (selected) values[6] = selected;
      if (cover) values[6] = cover;
      const key = uploaded ?? url(body.audioUrl) ?? oldKey;
      if (!key) throw new CatalogError("Hãy chọn tệp hoặc nhập URL bài hát.");
      const params = [...values, key, id ?? slug(title) + "-" + randomUUID()];
      const result = await db.query(
        id
          ? `UPDATE tracks SET title=$1,duration_seconds=$2,rights_owner=$3,license_scope=$4,
          energy=$5,bpm=$6,artwork_url=$7,is_active=$8,metadata=(metadata-'pendingR2') || jsonb_build_object('mood',$9::text),
          storage_key=$10,published_at=CASE WHEN $8 THEN COALESCE(published_at,now()) ELSE NULL END
          WHERE id=$11 RETURNING id`
          : `INSERT INTO tracks(title,duration_seconds,rights_owner,license_scope,energy,bpm,artwork_url,is_active,metadata,storage_key,slug,published_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,jsonb_build_object('mood',$9::text),$10,$11,CASE WHEN $8 THEN now() END) RETURNING id`,
        params,
      );
      await setCredit(db, result.rows[0].id, "artist", "", artistId);
      await setCredit(db, result.rows[0].id, "genre", genre);
      if (key === oldKey) oldKey = undefined;
    });
  } catch (err) {
    if (cover) await discardUpload(cover);
    if (uploaded) await discardUpload(uploaded);
    throw err;
  }
  if (oldCover && oldCover !== values[6]) await discardUpload(oldCover);
  if (oldKey) await discardUpload(oldKey);
}

export async function savePlaylist(body: Record<string, unknown>, id?: string) {
  const name = field(body.name, "Tên playlist");
  if (!Array.isArray(body.trackIds) || typeof body.public !== "boolean")
    throw new CatalogError("Playlist không hợp lệ.");
  const ids = [...new Set(body.trackIds.map(uuid))];
  await withTransaction(async (db) => {
    const result = await db.query(
      id
        ? `UPDATE playlists SET name=$1,description=$2,mood=$3,is_public=$4
       WHERE id=$5 AND business_id IS NULL AND is_active RETURNING id`
        : `INSERT INTO playlists(name,description,mood,is_public,slug) VALUES($1,$2,$3,$4,$5) RETURNING id`,
      [
        name,
        field(body.description, "Mô tả", 1500, false),
        field(body.mood, "Cảm xúc", 100, false),
        body.public,
        id ?? slug(name) + "-" + randomUUID(),
      ],
    );
    if (!result.rowCount)
      throw new CatalogError("Không tìm thấy playlist.", 404);
    const listId = result.rows[0].id;
    await db.query("DELETE FROM playlist_tracks WHERE playlist_id=$1", [
      listId,
    ]);
    await db.query(
      `INSERT INTO playlist_tracks(playlist_id,track_id,position)
      SELECT $1,track_id,ord FROM unnest($2::uuid[]) WITH ORDINALITY AS s(track_id,ord)`,
      [listId, ids],
    );
  });
}
