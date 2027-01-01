import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import pg from "pg";
import test from "node:test";

test("private playlists and artist dashboard", async (t) => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  const schema = "test_music_" + randomUUID().replaceAll("-", "");
  const setup = new pg.Client({ connectionString: url.href });
  await setup.connect();
  await setup.query("CREATE SCHEMA " + schema);
  t.after(async () => {
    await setup.query("DROP SCHEMA " + schema + " CASCADE");
    await setup.end();
  });
  url.searchParams.set("options", "-c search_path=" + schema);
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    DATABASE_SSL: "false",
    JWT_SECRET: randomUUID(),
    JWT_REFRESH_SECRET: randomUUID(),
    CATALOG_ADMIN_EMAILS: "admin@example.org",
    R2_ACCOUNT_ID: "",
    R2_ACCESS_KEY_ID: "",
    R2_SECRET_ACCESS_KEY: "",
    R2_BUCKET: "",
  });
  const { query, closeDatabase } = await import("../src/config/database.ts");
  const { closeRedis } = await import("../src/config/redis.ts");
  const { config } = await import("../src/config/index.ts");
  const { app } = await import("../src/app.ts");
  const { createSession, findUserByEmail } = await import(
    "../src/services/auth.service.ts"
  );
  t.after(async () => {
    await closeDatabase();
    await closeRedis();
  });
  assert.equal((await query("select current_schema() s")).rows[0].s, schema);
  const sql = (name) =>
    readFileSync(
      new URL("../database/" + name + ".sql", import.meta.url),
      "utf8",
    );
  await query(
    sql("schema").replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", ""),
  );
  const migrate = sql("migrations/008_personal_music");
  await query(migrate);
  await query(migrate);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const business = (
    await query(
      "INSERT INTO businesses(display_name,legal_name) VALUES('test','test') RETURNING id",
    )
  ).rows[0].id;
  async function client(name) {
    const email = name + "@example.org";
    await query(
      "INSERT INTO app_users(business_id,full_name,email,email_verified_at) VALUES($1,$2,$3,now())",
      [business, name, email],
    );
    const session = await createSession(await findUserByEmail(email));
    return async (path, method = "GET", body, status = 200) => {
      const r = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/v1" + path,
        {
          method,
          headers: {
            cookie: config.sessionCookieName + "=" + session.accessToken,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        },
      );
      assert.equal(r.status, status, path + " " + r.status);
      return r.status === 204 ? null : (await r.json()).data;
    };
  }
  const admin = await client("admin"),
    artist = await client("artist"),
    other = await client("other");
  await admin("/admin/staff", "PUT", {
    email: "artist@example.org",
    role: "artist",
  });
  const catalog = await admin("/admin");
  const primary = catalog.artists.find((a) => a.name === "Todiu");
  assert.ok(primary);
  const song = {
    title: "Test",
    genre: "Pop",
    durationSeconds: 180,
    energy: 3,
    rightsOwner: "Own",
    licenseScope: "Test",
    active: true,
    audioUrl: "https://example.org/a.mp3",
    artistId: primary.id,
  };
  await artist("/admin/tracks", "POST", song, 201);
  const draft = (await artist("/admin")).tracks[0];
  assert.equal(draft.artist, "artist");
  assert.equal(draft.active, false);
  await artist("/admin/sync-r2", "POST", {}, 403);
  await artist("/admin/tracks/" + draft.id, "PUT", song, 403);
  await admin("/admin/tracks/" + draft.id, "PUT", {
    ...song,
    artistId: draft.artistId,
  });
  await admin(
    "/admin/tracks",
    "POST",
    { ...song, artistId: "", audioUrl: "https://example.org/b.mp3" },
    201,
  );
  const second = (await admin("/admin")).tracks.find((t) => t.id !== draft.id);
  assert.equal(second.artist, null);
  assert.equal((await artist("/admin")).tracks.length, 1);
  await admin(
    "/catalog/tracks/" + draft.slug + "/play",
    "POST",
    { seconds: 5 },
    204,
  );
  await admin(
    "/catalog/tracks/" + draft.slug + "/play",
    "POST",
    { seconds: 15, continuation: true },
    204,
  );
  await admin(
    "/catalog/tracks/" + second.slug + "/play",
    "POST",
    { seconds: 5 },
    204,
  );
  const report = await artist("/admin/stats?days=30&track=" + draft.id);
  assert.equal(report.length, 30);
  assert.equal(report.at(-1).plays, 1);
  assert.equal(report.at(-1).seconds, 20);
  assert.equal(
    (await artist("/admin/stats?track=" + second.id)).at(-1).plays,
    0,
  );
  const path = "/account/playlists";
  const body = { title: "Private", trackIds: [draft.slug, second.slug] };
  const first = await artist(path, "POST", body);
  await artist(path, "POST", { ...body, title: "Two" });
  assert.equal((await artist(path)).length, 2);
  assert.deepEqual(await admin(path), []);
  assert.deepEqual(await other(path), []);
  await other(path + "/" + first.id, "PUT", body, 404);
  await other(path + "/" + first.id, "DELETE", undefined, 404);
  await artist(
    path + "/" + first.id,
    "PUT",
    { ...body, trackIds: ["missing"] },
    409,
  );
  assert.deepEqual(
    (await artist(path)).find((p) => p.id === first.id).trackIds,
    body.trackIds,
  );
  await artist(path + "/" + first.id, "PUT", {
    ...body,
    trackIds: [second.slug],
  });
  await artist(path + "/" + first.id, "DELETE");
  assert.equal((await artist(path)).length, 1);
});
