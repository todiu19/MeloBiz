import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import type { query } from "../config/database.js";
import { audioDir, audioMime, audioName } from "./catalog-audio.js";
import { copyAndVerify } from "./r2.js";

async function copyTrack(dir: string, name: string) {
  if (!audioName.test(name)) throw new Error("Tên tệp không hợp lệ");
  const file = await open(
    path.join(dir, name),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    if (!stat.isFile() || !stat.size || stat.size > 15 * 1024 * 1024)
      throw new Error("Tệp không hợp lệ hoặc vượt 15 MB");
    await copyAndVerify(
      "music/" + name,
      await file.readFile(),
      audioMime(name),
    );
  } finally {
    await file.close();
  }
}

// Copy sequentially without holding a transaction open during network calls.
export async function migrateLocalAudio(db: typeof query, dir = audioDir) {
  const summary = { migrated: 0, skipped: 0, failed: 0 };
  const { rows } = await db<{ id: string; storage_key: string }>(
    "SELECT id, storage_key FROM tracks WHERE storage_key LIKE 'local:%' ORDER BY id",
  );
  for (const { id, storage_key } of rows) {
    const name = storage_key.slice(6);
    try {
      await copyTrack(dir, name);
      // A concurrent editor may have replaced the audio during the upload.
      const result = await db(
        "UPDATE tracks SET storage_key=$1 WHERE id=$2 AND storage_key=$3",
        ["r2:" + name, id, storage_key],
      );
      if (result.rowCount) summary.migrated++;
      else summary.skipped++;
    } catch (error) {
      summary.failed++;
      const reason = error instanceof Error ? error.message : "Không rõ lỗi";
      console.warn("R2 migration", id, reason);
    }
  }
  return summary;
}
