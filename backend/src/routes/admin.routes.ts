import { coverName, mediaStorage, streamObject } from "../services/r2.js";
import express, { Router, type ErrorRequestHandler } from "express";
import { config } from "../config/index.js";
import { query } from "../config/database.js";
import { EMAIL_PATTERN } from "../constants/auth.constants.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { catalogRole } from "../services/catalog-access.js";
import {
  audioDir,
  audioName,
  CatalogError,
} from "../services/catalog-audio.js";
import {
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
  res.locals.role = role;
  next();
});

adminRouter.get("/", async (req, res) => {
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
      ...(await catalogData()),
      mediaStorage,
      staff,
      role: res.locals.role,
      email: req.authUser!.email,
    },
  });
});

adminRouter.get("/covers/:name", async (req, res) => {
  const name = req.params.name;
  if (!coverName.test(name)) return res.sendStatus(404);
  const found = await query("SELECT 1 FROM tracks WHERE artwork_url=$1", [
    "/catalog/covers/" + name,
  ]);
  if (!found.rowCount) return res.sendStatus(404);
  return streamObject(req, res, "covers/" + name);
});

adminRouter.get("/audio/:name", async (req, res) => {
  const name = req.params.name;
  if (!audioName.test(name)) return res.sendStatus(404);
  const found = await query(
    "SELECT storage_key FROM tracks WHERE storage_key IN ($1,$2)",
    ["local:" + name, "r2:" + name],
  );
  if (!found.rowCount) return res.sendStatus(404);
  if (found.rows[0]?.storage_key === "r2:" + name)
    return streamObject(req, res, "music/" + name);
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
    !["admin", "editor", "viewer", null].includes(role)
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
    await save(req.body ?? {});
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
