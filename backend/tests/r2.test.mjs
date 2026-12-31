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
