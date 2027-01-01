import test from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
Object.assign(process.env, {
  R2_ACCOUNT_ID: "a".repeat(32),
  R2_BUCKET: "test-bucket",
  R2_ACCESS_KEY_ID: "test",
  R2_SECRET_ACCESS_KEY: "test-secret",
});
const { storeAudio, storeCover, discardUpload, audioUrl } = await import(
  "../src/services/catalog-audio.ts"
);
const { streamObject } = await import("../src/services/r2.ts");

test("private R2 audio and cover lifecycle, including byte ranges", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (request) => {
    assert.match(request.headers.get("authorization"), /^AWS4-HMAC-SHA256 /);
    assert.equal(
      new URL(request.url).hostname,
      "a".repeat(32) + ".r2.cloudflarestorage.com",
    );
    calls.push(request.method + " " + new URL(request.url).pathname);
    if (request.method === "GET") {
      assert.equal(request.headers.get("range"), "bytes=0-3");
      return new Response("RIFF", {
        status: 206,
        headers: { "content-range": "bytes 0-3/12" },
      });
    }
    return new Response(null, { status: 200 });
  });
  await assert.rejects(storeCover("invalid"));
  const audio = await storeAudio(
    "x.wav",
    Buffer.from("RIFF0000WAVE").toString("base64"),
  );
  const cover = await storeCover("iVBORw0KGgo=");
  const name = audio.slice(3);
  assert.equal(audioUrl(audio), "/catalog/audio/" + name);
  const chunks = [];
  const res = new Writable({
    write(data, _, done) {
      chunks.push(data);
      done();
    },
  });
  const headers = {};
  res.set = (key, value) => (headers[key] = value);
  res.status = (code) => assert.equal(code, 206);
  await streamObject(
    { method: "GET", headers: { range: "bytes=0-3" } },
    res,
    "music/" + name,
  );
  assert.equal(headers["content-range"], "bytes 0-3/12");
  assert.equal(Buffer.concat(chunks).toString(), "RIFF");
  await discardUpload(audio);
  await discardUpload(cover);
  const music = "/test-bucket/music/" + name;
  const image = "/test-bucket/covers/" + cover.split("/").pop();
  assert.deepEqual(calls, [
    "PUT " + music,
    "PUT " + image,
    "GET " + music,
    "DELETE " + music,
    "DELETE " + image,
  ]);
});

test("migrate local audio safely and resume partial transfers", async (t) => {
  const { mkdtemp, writeFile, readFile, rm, symlink } = await import(
    "node:fs/promises"
  );
  const { tmpdir } = await import("node:os");
  const { randomUUID } = await import("node:crypto");
  const { migrateLocalAudio } = await import(
    "../src/services/migrate-local-audio.ts"
  );
  const dir = await mkdtemp(tmpdir() + "/melobiz-audio-");
  t.after(() => rm(dir, { recursive: true, force: true }));
  const names = Array.from({ length: 7 }, () => randomUUID() + ".mp3");
  const [missing, link, mismatch, resumed, changed, denied, good] = names;
  const bytes = Buffer.from("ID3-test");
  for (const name of names.slice(2)) await writeFile(dir + "/" + name, bytes);
  await symlink(dir + "/" + good, dir + "/" + link);
  const tracks = new Map(names.map((name) => [name, "local:" + name]));
  const db = async (sql, values) => {
    if (!values) {
      assert.match(sql, /WHERE storage_key LIKE 'local:%'/);
      return {
        rows: [...tracks]
          .filter(([, key]) => key.startsWith("local:"))
          .map(([id, storage_key]) => ({ id, storage_key })),
      };
    }
    assert.match(sql, /WHERE id=\$2 AND storage_key=\$3/);
    const [key, id, old] = values;
    if (tracks.get(id) !== old) return { rowCount: 0 };
    tracks.set(id, key);
    return { rowCount: 1 };
  };
  const objects = new Map([
    [mismatch, Buffer.from("ID3-xxxx")],
    [resumed, bytes],
  ]);
  const puts = [];
  t.mock.method(globalThis, "fetch", async (request) => {
    const name = new URL(request.url).pathname.split("/").pop();
    if (request.method === "PUT") {
      puts.push(name);
      assert.equal(request.headers.get("if-none-match"), "*");
      assert.equal(request.headers.get("content-type"), "audio/mpeg");
      if (name === denied) return new Response(null, { status: 403 });
      if (objects.has(name)) return new Response(null, { status: 412 });
      objects.set(name, Buffer.from(await request.arrayBuffer()));
      return new Response(null);
    }
    assert.equal(request.method, "GET");
    if (name === changed) tracks.set(name, "https://example.org/new.mp3");
    const obj = objects.get(name);
    return new Response(obj, {
      headers: { "content-length": String(obj.length) },
    });
  });
  t.mock.method(console, "warn", () => {});
  assert.deepEqual(await migrateLocalAudio(db, dir), {
    migrated: 2,
    skipped: 1,
    failed: 4,
  });
  assert.deepEqual(puts, names.slice(2));
  for (const name of [missing, link, mismatch, denied]) {
    assert.equal(tracks.get(name), "local:" + name);
    tracks.delete(name);
  }
  assert.equal(tracks.get(changed), "https://example.org/new.mp3");
  for (const name of [resumed, good]) {
    assert.equal(tracks.get(name), "r2:" + name);
    assert.deepEqual(await readFile(dir + "/" + name), bytes);
    assert.deepEqual(objects.get(name), bytes);
  }
  assert.deepEqual(await migrateLocalAudio(db, dir), {
    migrated: 0,
    skipped: 0,
    failed: 0,
  });
  assert.deepEqual(puts, names.slice(2));
});

test("manual R2 uploads become distinct private drafts with matching covers across pages", async (t) => {
  const { syncR2, importedKey } = await import("../src/services/r2-import.ts");
  const file = "test-bucket/music/Nhạc #1 + 2.MP3";
  const cover = "test-bucket/covers/Nhạc #1 + 2.png";
  const dbRows = [];
  const db = async (sql, args) => {
    if (!args) return { rows: dbRows };
    assert.match(sql, /false,jsonb_build_object/);
    dbRows.push({ storage_key: args[2], artwork: args[3], title: args[0] });
    return { rowCount: 1 };
  };
  t.mock.method(globalThis, "fetch", async (req) => {
    const url = new URL(req.url);
    const next = url.searchParams.get("continuation-token");
    if (next) assert.equal(next, "token+1");
    const keys = next
      ? [cover, "private/test.mp3", "music/../secret.mp3"]
      : [file, "music/" + "a".repeat(36) + ".mp3", "music/notes.txt"];
    return new Response(
      "<ListBucketResult><EncodingType>url</EncodingType>" +
        keys
          .map(
            (k) =>
              "<Contents><Key>" +
              encodeURIComponent(k) +
              "</Key><Size>100</Size></Contents>",
          )
          .join("") +
        (next
          ? ""
          : "<IsTruncated>true</IsTruncated><NextContinuationToken>token+1</NextContinuationToken>") +
        "</ListBucketResult>",
    );
  });
  assert.equal((await syncR2(db)).added, 1);
  assert.equal((await syncR2(db)).added, 0);
  const row = dbRows[0];
  assert.equal(row.title, "Nhạc #1 + 2");
  assert.equal(
    importedKey(audioUrl(row.storage_key).split("/").pop(), "music"),
    file,
  );
  assert.equal(importedKey(row.artwork.slice(16), "covers"), cover);
  assert.equal(importedKey(row.artwork.slice(16), "music"), null);
  dbRows[0] = { storage_key: "r2:replacement", source: row.storage_key };
  assert.equal((await syncR2(db)).added, 0);
});

test("R2 listing only runs on demand, coalesces requests and links a late cover", async (t) => {
  const { createR2Scanner } = await import("../src/services/r2-import.ts");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (calls === 2) return new Response(null, { status: 403 });
    const files = ["music/tea.MP3"];
    if (calls > 2) files.push("covers/tea.png");
    return new Response(
      "<ListBucketResult>" +
        files
          .map(
            (k) => "<Contents><Key>" + k + "</Key><Size>111</Size></Contents>",
          )
          .join("") +
        "</ListBucketResult>",
    );
  });
  const rows = [];
  let linked = false;
  const scanner = createR2Scanner(async (sql, args) => {
    if (!args) return { rows };
    if (sql.includes("INSERT"))
      rows.push({ storage_key: args[2], waiting: true });
    else {
      assert.match(sql, /UPDATE tracks SET artwork_url/);
      assert.equal(args[1], rows[0].storage_key);
      linked = true;
    }
    return { rowCount: 1 };
  });
  assert.deepEqual(scanner.covers(), []);
  assert.equal(calls, 0);
  const first = scanner.scan();
  assert.equal(first, scanner.scan());
  await first;
  assert.equal(calls, 1);
  await assert.rejects(scanner.scan(), /403/);
  assert.equal(calls, 2);
  await scanner.scan();
  assert.equal(scanner.covers().length, 1);
  assert.equal(calls, 3);
  assert.equal(rows.length, 1);
  assert.ok(linked);
});
