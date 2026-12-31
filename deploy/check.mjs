import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import assert from "node:assert/strict";
const config = parseEnv(
  readFileSync(new URL("../.env", import.meta.url), "utf8"),
);
const base = config.PUBLIC_URL;
const check = async (path, status = 200, data) => {
  const res = await fetch(new URL(path, base), {
    redirect: "manual",
    signal: AbortSignal.timeout(380000),
    ...(data && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  });
  assert.equal(res.status, status, path + " returned " + res.status);
  console.log(status, path);
  if (
    status === 200 &&
    res.headers.get("content-type")?.includes("application/json")
  )
    return res.json();
  await res.body?.cancel();
};
assert.equal((await check("/health")).success, true);
for (const path of [
  "/",
  "/admin",
  "/app",
  "/api/v1/pricing",
  "/api/v1/catalog/tracks",
])
  await check(path);
await check("/api/v1/admin", 401);
const { data: state } = await check("/api/v1/ai/status");
console.log(state);
for (const key of [
  "neo4jConnected",
  "aiTaggerConnected",
  "aiTaggerModelLoaded",
])
  assert.ok(state[key], key);
assert.ok(state.documentCount > 0, "Kho tri thức trống");
if (process.argv.includes("--ai")) {
  const { data: chat } = await check("/api/v1/ai/chat", 200, {
    message: "Dùng thử MeloBiz được bao nhiêu ngày?",
  });
  assert.equal(
    chat.mode,
    state.geminiConfigured ? "gemini" : "graph-extractive",
  );
  assert.ok(chat.sources.some((x) => x.id === "faq:trial"));
  assert.match(chat.reply, /14/);
  if (!state.geminiConfigured) {
    assert.equal(chat.retrieval, "keyword");
    const ask = async (message) =>
      (await check("/api/v1/ai/chat", 200, { message })).data;
    assert.match(
      (await ask("dung thu melobiz duoc bao nhieu ngay")).reply,
      /14/,
    );
    assert.equal(
      (await ask("Hôm nay giá vàng là bao nhiêu?")).sources.length,
      0,
    );
    assert.ok(
      (
        await ask("Quán cà phê phát nhạc có phải trả tiền bản quyền không?")
      ).sources.some((s) => s.id.startsWith("law:")),
    );
  }
  const { data: planner } = await check("/api/v1/ai/schedule-suggest", 200, {
    prompt: "Quán cà phê nhạc piano thư giãn",
    openHour: 8,
    closeHour: 16,
  });
  assert.equal(
    planner.source,
    state.geminiConfigured ? "gemini" : "rule-fallback",
  );
  assert.ok(
    planner.slots.length && planner.slots.every((slot) => slot.tracks.length),
  );
  console.log(
    state.geminiConfigured
      ? "Gemini OK"
      : "Chưa cấu hình Gemini, đã kiểm tra chế độ dự phòng",
    planner.catalogSource,
  );
}
