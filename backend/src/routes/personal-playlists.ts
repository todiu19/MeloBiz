import { Router } from "express";
import { query, withTransaction } from "../config/database.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { CatalogError } from "../services/catalog-audio.js";
import { field, uuid } from "../services/admin-catalog.js";

export const personal = Router();
personal.use(requireAuth, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
personal.get("/", async (req, res) => {
  const lists = await query(
    `SELECT p.id,p.name AS title, ARRAY(
 SELECT t.slug FROM personal_playlist_tracks x JOIN tracks t ON t.id=x.track_id
 WHERE x.playlist_id=p.id AND t.is_active ORDER BY x.position) AS "trackIds"
 FROM personal_playlists p WHERE p.owner_id=$1 ORDER BY p.created_at DESC`,
    [req.authUser!.id],
  );
  res.json({ success: true, data: lists.rows });
});
for (const method of ["post", "put"] as const) {
  personal[method](method === "post" ? "/" : "/:id", async (req, res) => {
    const owner = req.authUser!.id;
    const id =
      method === "put" ? uuid("id" in req.params ? req.params.id : "") : null;
    const name = field(req.body?.title, "Tên danh sách", 120);
    const ids = req.body?.trackIds;
    if (
      !Array.isArray(ids) ||
      ids.length > 1000 ||
      ids.some((x) => typeof x !== "string") ||
      new Set(ids).size !== ids.length
    )
      throw new CatalogError("Danh sách bài hát không hợp lệ.");
    const saved = await withTransaction(async (db) => {
      const result = id
        ? await db.query(
            "UPDATE personal_playlists SET name=$1 WHERE owner_id=$2 AND id=$3 RETURNING id",
            [name, owner, id],
          )
        : await db.query(
            "INSERT INTO personal_playlists(name,owner_id) VALUES($1,$2) RETURNING id",
            [name, owner],
          );
      if (!result.rowCount)
        throw new CatalogError("Không tìm thấy danh sách.", 404);
      const key = result.rows[0].id;
      if (id)
        await db.query(
          "DELETE FROM personal_playlist_tracks WHERE playlist_id=$1",
          [key],
        );
      const inserted = await db.query(
        `INSERT INTO personal_playlist_tracks(playlist_id,track_id,position)
 SELECT $1,t.id,x.pos FROM unnest($2::text[]) WITH ORDINALITY x(slug,pos) JOIN tracks t ON x.slug=t.slug AND t.is_active`,
        [key, ids],
      );
      if (inserted.rowCount !== ids.length)
        throw new CatalogError(
          "Một số bài không còn công khai. Hãy tải lại kho nhạc.",
          409,
        );
      return key;
    });
    res.json({
      success: true,
      data: { id: saved, title: name, trackIds: ids },
    });
  });
}
personal.delete("/:id", async (req, res) => {
  const r = await query(
    "DELETE FROM personal_playlists WHERE owner_id=$1 AND id=$2",
    [req.authUser!.id, uuid(req.params.id)],
  );
  if (!r.rowCount) throw new CatalogError("Không tìm thấy danh sách.", 404);
  res.json({ success: true });
});
personal.use(((err, _req, res, next) => {
  if (err instanceof CatalogError)
    res.status(err.status).json({ success: false, message: err.message });
  else next(err);
}) as import("express").ErrorRequestHandler);
