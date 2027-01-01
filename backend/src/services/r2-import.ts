import { randomUUID } from "node:crypto";
import { SaxesParser } from "saxes";
import type { query } from "../config/database.js";
import { listPage, coverName } from "./r2.js";
import { audioName } from "./catalog-audio.js";

const bucket = process.env.R2_BUCKET?.trim();
type Folder = "music" | "covers";

function relativeKey(key: string, folder: Folder) {
  const prefix = key.startsWith(bucket + "/") ? bucket + "/" : "";
  if (
    !key.startsWith(prefix + folder + "/") ||
    key.includes("\\") ||
    key.split("/").some((part) => !part || part === "." || part === "..")
  )
    return null;
  const name = key.slice((prefix + folder + "/").length);
  if (folder === "music") {
    if (
      !/\.(mp3|wav|ogg|flac|m4a)$/i.test(name) ||
      (!prefix && audioName.test(name))
    )
      return null;
  } else if (
    !/\.(png|jpe?g|webp)$/i.test(name) ||
    (!prefix && coverName.test(name))
  )
    return null;
  return name;
}

// External objects use a distinct namespace so replacing a track never deletes the source.
function alias(key: string) {
  return "import-" + Buffer.from(key).toString("base64url");
}
export function importedKey(name: string, folder: Folder) {
  if (!name.startsWith("import-") || name.length > 1400) return null;
  const key = Buffer.from(name.slice(7), "base64url").toString();
  return alias(key) === name && relativeKey(key, folder) ? key : null;
}

export function parsePage(xml: string) {
  const keys: string[] = [];
  let text = "",
    key = "",
    next = "",
    encoding = "",
    truncated = false;
  const parser = new SaxesParser();
  parser.on("opentag", () => {
    text = "";
  });
  parser.on("text", (value) => {
    text += value;
  });
  parser.on("closetag", (tag) => {
    if (tag.name === "Key") key = text;
    if (tag.name === "Size" && Number(text) > 0 && key) keys.push(key);
    if (tag.name === "NextContinuationToken") next = text;
    if (tag.name === "IsTruncated") truncated = text === "true";
    if (tag.name === "EncodingType") encoding = text;
  });
  parser.write(xml).close();
  if (truncated && !next) throw new Error("Missing R2 continuation token");
  return {
    keys: encoding === "url" ? keys.map(decodeURIComponent) : keys,
    next,
  };
}

const stem = (name: string) =>
  name
    .replace(/\.[^.]+$/, "")
    .normalize("NFC")
    .toLowerCase();

export async function syncR2(db: typeof query) {
  const covers = [];
  const music = [];
  let token = "";
  do {
    const page = parsePage(await listPage(token));
    for (const key of page.keys) {
      const name = relativeKey(key, "music");
      const image = relativeKey(key, "covers");
      if (name) music.push({ name, storage: "r2:" + alias(key) });
      if (image)
        covers.push({ name: image, url: "/catalog/covers/" + alias(key) });
    }
    if (page.next && token === page.next) throw new Error("Repeated R2 page");
    token = page.next;
  } while (token);

  const artwork = new Map(covers.map((c) => [stem(c.name), c.url]));
  const known = await db(
    "SELECT storage_key, metadata->>'r2Source' AS source, metadata ? 'pendingR2' AND artwork_url IS NULL AND NOT (metadata ? 'deletedAt') AS waiting FROM tracks WHERE metadata ? 'r2Source' OR storage_key LIKE 'r2:import-%'",
  );
  const seen = new Set(
    known.rows.flatMap((row) => [row.storage_key, row.source]),
  );
  const waiting = new Set(
    known.rows.filter((row) => row.waiting).map((row) => row.storage_key),
  );
  let added = 0;
  for (const { name, storage } of music) {
    const cover = artwork.get(stem(name));
    if (seen.has(storage)) {
      if (cover && waiting.has(storage)) {
        await db(
          `UPDATE tracks SET artwork_url=$1 WHERE storage_key=$2 AND artwork_url IS NULL AND metadata ? 'pendingR2' AND NOT (metadata ? 'deletedAt') AND NOT is_active`,
          [cover, storage],
        );
      }
      continue;
    }
    const title =
      name
        .split("/")
        .pop()!
        .replace(/\.[^.]+$/, "")
        .trim()
        .slice(0, 180) || "R2";
    // Positive duration is required by the existing schema. Hide the placeholder until review.
    const result = await db(
      `INSERT INTO tracks(title,slug,duration_seconds,storage_key,artwork_url,
        rights_owner,license_scope,is_active,metadata)
       VALUES($1,$2,1,$3,$4,'','',false,jsonb_build_object('r2Source',$3::text,'pendingR2',true))
       ON CONFLICT(storage_key) DO NOTHING`,
      [title, "import-" + randomUUID(), storage, cover ?? null],
    );
    added += result.rowCount ?? 0;
  }
  return { added, covers };
}

export function createR2Scanner(db: typeof query) {
  let active: ReturnType<typeof syncR2> | undefined;
  let covers: { name: string; url: string }[] = [];

  function scan() {
    active ??= syncR2(db)
      .then((result) => {
        covers = result.covers;
        return result;
      })
      .finally(() => {
        active = undefined;
      });
    return active;
  }

  return { scan, covers: () => covers };
}
