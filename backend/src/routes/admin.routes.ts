import { scanner } from "../services/catalog-scanner.js";
import { importedKey } from "../services/r2-import.js";
import { coverName, mediaStorage, streamObject } from "../services/r2.js";
import express, { Router, type ErrorRequestHandler } from "express";
import { config } from "../config/index.js";
import { query } from "../config/database.js";
import { EMAIL_PATTERN } from "../constants/auth.constants.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { catalogRole, ensureArtists } from "../services/catalog-access.js";
import {
  audioDir,
  audioName,
  CatalogError,
} from "../services/catalog-audio.js";
import {
  primaryArtist,
  catalogData,
  field,
  savePlaylist,
  saveTrack,
  uuid,
} from "../services/admin-catalog.js";

export const adminRouter = Router();

adminRouter.use(requireAuth, async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const role = await catalogRole(req.authUser!);
  if (!role || (role === "viewer" && !["GET", "HEAD"].includes(req.method))) {
    return res.status(403).json({
      success: false,
      message: "Bạn không có quyền thực hiện thao tác này.",
    });
  }
  if (role === "artist") {
    if (
      !(
        (["GET", "HEAD"].includes(req.method) &&
          (["/", "/stats"].includes(req.path) ||
            /^\/(audio|covers)\//.test(req.path))) ||
        (req.method === "POST" && req.path === "/tracks")
      )
    )
      return res
        .status(403)
        .json({
          success: false,
          message: "Nghệ sĩ chỉ được gửi bài và xem nhạc của mình.",
        });
    await ensureArtists();
    const artist = (
      await query("SELECT id FROM artists WHERE account_id=$1", [
        req.authUser!.id,
      ])
    ).rows[0];
    if (!artist) return res.sendStatus(403);
    res.locals.artist = artist.id;
  }
  res.locals.role = role;
  next();
});

adminRouter.post("/sync-r2", async (_req, res) => {
  if (mediaStorage !== "r2") throw new CatalogError("Chưa cấu hình đầy đủ R2.");
  try {
    const { added } = await scanner.scan();
    res.json({ success: true, data: { added } });
  } catch {
    throw new CatalogError(
      "Không đồng bộ được R2. Kiểm tra bucket và quyền liệt kê tệp.",
      502,
    );
  }
});

adminRouter.get("/", async (req, res) => {
  if (!res.locals.artist) await ensureArtists();
  const artists = (
    await query(
      "SELECT id,name FROM artists WHERE $1::uuid IS NULL OR id=$1 ORDER BY lower(name),id",
      [res.locals.artist ?? null],
    )
  ).rows;
  const staff =
    res.locals.role === "admin"
      ? (
          await query(
            `SELECT s.email,s.role,s.locked,u.full_name AS name
     FROM (SELECT email,role,false AS locked FROM catalog_staff WHERE NOT email=ANY($1::text[])
           UNION ALL SELECT unnest($1::text[]),'admin',true) s
     LEFT JOIN app_users u ON lower(u.email)=s.email ORDER BY s.locked DESC,s.email`,
            [[...config.catalogAdmins]],
          )
        ).rows
      : [];
  res.json({
    success: true,
    data: {
      ...(await catalogData(res.locals.artist ?? null)),
      artists,
      mediaStorage,
      covers:
        res.locals.artist || res.locals.role === "viewer"
          ? []
          : scanner.covers(),
      staff,
      role: res.locals.role,
      email: req.authUser!.email,
    },
  });
});

adminRouter.get("/stats", async (req, res) => {
  const track = req.query.track ? uuid(req.query.track) : null;
  const days = Number(req.query.days ?? 7);
  if (![7, 30, 90].includes(days))
    throw new CatalogError("Khoảng thời gian không hợp lệ.");
  const result = await query(
    `WITH eligible AS (
 SELECT t.id FROM tracks t WHERE NOT (metadata ? 'deletedAt') AND ($1::uuid IS NULL OR ${primaryArtist}=$1) AND ($2::uuid IS NULL OR t.id=$2)
 ), counts AS (
 SELECT w.day,w.plays,w.seconds_played FROM catalog_web_plays w JOIN eligible e ON e.id=w.track_id WHERE w.day>current_date-$3::int
 UNION ALL SELECT h.started_at::date,1,h.seconds_played FROM play_history h JOIN eligible e ON e.id=h.track_id WHERE h.started_at>=current_date-($3::int-1)
 )
 SELECT d::date::text AS day,coalesce(sum(plays),0)::int AS plays,coalesce(sum(seconds_played),0)::float AS seconds FROM generate_series(current_date-($3::int-1),current_date,'1 day') d LEFT JOIN counts ON day=d::date GROUP BY d ORDER BY d`,
    [res.locals.artist ?? null, track, days],
  );
  res.json({ success: true, data: result.rows });
});

adminRouter.get("/covers/:name", async (req, res) => {
  const name = req.params.name;
  const source = importedKey(name, "covers");
  if (!source && !coverName.test(name)) return res.sendStatus(404);
  const found = await query(
    `SELECT 1 FROM tracks t WHERE artwork_url=$1 AND ($2::uuid IS NULL OR ${primaryArtist}=$2)`,
    ["/catalog/covers/" + name, res.locals.artist ?? null],
  );
  if (!found.rowCount) return res.sendStatus(404);
  return streamObject(req, res, source ?? "covers/" + name);
});

adminRouter.get("/audio/:name", async (req, res) => {
  const name = req.params.name;
  const source = importedKey(name, "music");
  if (!source && !audioName.test(name)) return res.sendStatus(404);
  const found = await query(
    `SELECT storage_key FROM tracks t WHERE storage_key IN ($1,$2) AND ($3::uuid IS NULL OR ${primaryArtist}=$3)`,
    ["local:" + name, "r2:" + name, res.locals.artist ?? null],
  );
  if (!found.rowCount) return res.sendStatus(404);
  if (found.rows[0]?.storage_key === "r2:" + name)
    return streamObject(req, res, source ?? "music/" + name);
  if (source) return res.sendStatus(404);
  res.sendFile(name, { root: audioDir });
});

adminRouter.use("/staff", (_req, res, next) => {
  if (res.locals.role !== "admin")
    throw new CatalogError("Chỉ quản trị viên được phân quyền.", 403);
  next();
});
adminRouter.use("/tracks", express.json({ limit: "26mb" }));
adminRouter.use(express.json({ limit: "200kb" }));

adminRouter.put("/staff", async (req, res) => {
  const email = field(req.body?.email, "Email", 254).toLowerCase();
  const role = req.body?.role;
  if (
    !EMAIL_PATTERN.test(email) ||
    !["admin", "editor", "viewer", "artist", null].includes(role)
  )
    throw new CatalogError("Email hoặc vai trò không hợp lệ.");
  if (
    config.catalogAdmins.has(email) ||
    req.authUser!.email.toLowerCase() === email
  )
    throw new CatalogError(
      "Không thể thay đổi quyền của chính mình hoặc quản trị viên chính.",
      403,
    );
  if (role === null) {
    await query("DELETE FROM catalog_staff WHERE email=$1", [email]);
  } else {
    await query(
      `INSERT INTO catalog_staff(email,role,granted_by) VALUES ($1,$2,$3)
      ON CONFLICT(email) DO UPDATE SET role=excluded.role,granted_by=excluded.granted_by,updated_at=now()`,
      [email, role, req.authUser!.id],
    );
  }
  res.json({ success: true });
});

for (const [path, save] of [
  ["tracks", saveTrack],
  ["playlists", savePlaylist],
] as const) {
  adminRouter.post("/" + path, async (req, res) => {
    if (res.locals.artist) {
      await saveTrack({
        ...req.body,
        artistId: res.locals.artist,
        active: false,
        r2Cover: null,
      });
    } else await save(req.body ?? {});
    res.status(201).json({ success: true });
  });
  adminRouter.put("/" + path + "/:id", async (req, res) => {
    await save(req.body ?? {}, uuid(req.params.id));
    res.json({ success: true });
  });
}

adminRouter.delete("/tracks/:id", async (req, res) => {
  const result = await query(
    `UPDATE tracks SET is_active=false,
    metadata=metadata || jsonb_build_object('deletedAt',now())
    WHERE id=$1 AND NOT (metadata ? 'deletedAt')`,
    [uuid(req.params.id)],
  );
  if (!result.rowCount) throw new CatalogError("Không tìm thấy bài hát.", 404);
  res.json({ success: true });
});

adminRouter.post("/tracks/:id/restore", async (req, res) => {
  const result = await query(
    `UPDATE tracks SET metadata=metadata-'deletedAt',is_active=false
    WHERE id=$1 AND metadata ? 'deletedAt'`,
    [uuid(req.params.id)],
  );
  if (!result.rowCount)
    throw new CatalogError("Không tìm thấy bài trong thùng rác.", 404);
  res.json({ success: true });
});

adminRouter.delete("/playlists/:id", async (req, res) => {
  const result = await query(
    `UPDATE playlists SET is_active=false,is_public=false
    WHERE id=$1 AND business_id IS NULL AND is_active
    AND NOT EXISTS (SELECT 1 FROM play_schedule_items WHERE playlist_id=$1)
    AND NOT EXISTS (SELECT 1 FROM industry_playlists WHERE playlist_id=$1)`,
    [uuid(req.params.id)],
  );
  if (!result.rowCount)
    throw new CatalogError(
      "Không tìm thấy playlist hoặc playlist đang dùng trong lịch phát hay loại hình.",
      409,
    );
  res.json({ success: true });
});

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof CatalogError)
    return res
      .status(error.status)
      .json({ success: false, message: error.message });
  if (error.code === "23505" || error.code === "23503")
    return res.status(409).json({
      success: false,
      message:
        "Dữ liệu bị trùng hoặc liên kết đã thay đổi. Hãy kiểm tra URL và tải lại.",
    });
  next(error);
};
adminRouter.use(handleError);
