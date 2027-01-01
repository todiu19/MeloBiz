import { useR2, upload, discardObject, coverName } from "./r2.js";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const audioDir = fileURLToPath(
  new URL("../../uploads/music/", import.meta.url),
);
export const audioName = /^[0-9a-f-]{36}\.(mp3|wav|ogg|flac|m4a)$/;

export class CatalogError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function audioUrl(key: string) {
  if (key.startsWith("r2:")) return "/catalog/audio/" + key.slice(3);
  if (key.startsWith("local:")) return "/catalog/audio/" + key.slice(6);
  return /^https?:\/\//i.test(key) ? key : null;
}

export function audioMime(name: string) {
  const ext = path.extname(name);
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".m4a") return "audio/mp4";
  return "audio/" + ext.slice(1);
}

export async function storeAudio(fileName: string, base64: string) {
  const ext = path.extname(fileName).toLowerCase();
  const data = Buffer.from(base64, "base64");
  if (!data.length || data.length > 15 * 1024 * 1024)
    throw new CatalogError("Tệp nhạc phải có dung lượng từ 1 byte tới 15 MB.");
  const header = data.toString("latin1", 0, 12);
  const valid = {
    ".wav": header.startsWith("RIFF") && header.endsWith("WAVE"),
    ".mp3":
      header.startsWith("ID3") ||
      (data[0] === 255 && ((data[1] ?? 0) & 224) === 224),
    ".flac": header.startsWith("fLaC"),
    ".ogg": header.startsWith("OggS"),
    ".m4a": header.slice(4, 8) === "ftyp",
  }[ext];
  if (!valid)
    throw new CatalogError(
      "Định dạng hoặc nội dung tệp âm thanh không hợp lệ.",
    );
  const name = randomUUID() + ext;
  if (useR2) {
    await putObject("music/" + name, data, audioMime(name));
    return "r2:" + name;
  }
  await mkdir(audioDir, { recursive: true });
  await writeFile(path.join(audioDir, name), data, { flag: "wx" });
  return "local:" + name;
}

export async function discardUpload(key: string) {
  if (key.startsWith("r2:") && audioName.test(key.slice(3)))
    return discardObject("music/" + key.slice(3));
  if (key.startsWith("/catalog/covers/") && coverName.test(key.slice(16)))
    return discardObject("covers/" + key.slice(16));
  if (key.startsWith("local:") && audioName.test(key.slice(6))) {
    await unlink(path.join(audioDir, key.slice(6))).catch((error) =>
      console.warn("Audio cleanup", error.code),
    );
  }
}

export async function storeCover(base64: string) {
  const data = Buffer.from(base64, "base64");
  const ext =
    data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
      ? "png"
      : data.subarray(0, 3).toString("hex") === "ffd8ff"
        ? "jpg"
        : data.toString("ascii", 0, 4) === "RIFF" &&
            data.toString("ascii", 8, 12) === "WEBP"
          ? "webp"
          : "";
  if (!ext || data.length > 3 * 1024 * 1024)
    throw new CatalogError("Ảnh phải là PNG, JPEG hoặc WebP tối đa 3 MB.");
  const name = randomUUID() + "." + ext;
  await putObject(
    "covers/" + name,
    data,
    ext === "jpg" ? "image/jpeg" : "image/" + ext,
  );
  return "/catalog/covers/" + name;
}

async function putObject(key: string, data: Buffer, type: string) {
  try {
    await upload(key, data, type);
  } catch {
    throw new CatalogError(
      "Không thể tải tệp lên Cloudflare R2. Kiểm tra cấu hình và quyền ghi bucket.",
      502,
    );
  }
}
