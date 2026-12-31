import test from "node:test";
import assert from "node:assert/strict";
Object.assign(process.env, {
  DATABASE_URL: "postgres://localhost/unused",
  REDIS_URL: "redis://localhost",
  NEO4J_HTTP_URL: "http://graph.test",
  NEO4J_USER: "test",
  NEO4J_PASSWORD: "test",
  GEMINI_API_KEY: "mock-key",
  GEMINI_MODEL: "gemini-3.6-flash",
});
const { pool } = await import("../src/config/database.ts");
const { redis } = await import("../src/config/redis.ts");
const { config } = await import("../src/config/index.ts");
const { answerChatbotQuestion } = await import(
  "../src/services/chatbot.service.ts"
);
const { suggestPlaylistSchedule } = await import(
  "../src/services/playlist-ai.service.ts"
);
pool.query = async () => ({ rows: [] });
redis.connect = async () => {};
redis.get = async () => null;
redis.set = async () => {};
const plan = { prompt: "Quán cà phê", openHour: 8, closeHour: 17 };
const chat = {
  message: "Có dùng thử không?",
  history: [{ role: "user", content: "MELO-2026-001" }],
};

function stub(t, respond) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith(":embedContent"))
      return Response.json({ embedding: { values: Array(768).fill(1) } });
    if (
      url.startsWith("http://graph.test/") &&
      JSON.parse(init.body).statement.includes("count(d)")
    )
      return Response.json({ data: { fields: ["total"], values: [[1]] } });
    if (url.startsWith("http://graph.test/"))
      return Response.json({
        data: {
          fields: ["id", "title", "content", "score"],
          values: [["trial", "Dùng thử", "14 ngày", 0.98]],
        },
      });
    const request = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, request });
    return respond(request);
  });
  return calls;
}
function reply(text) {
  return Response.json({
    candidates: [
      {
        finishReason: "STOP",
        content: { parts: [{ thought: true, text: "private" }, { text }] },
      },
    ],
  });
}
test("Chat and schedule use Gemini with retrieval and catalog constraints", async (t) => {
  const calls = stub(t, (body) =>
    reply(
      body.generationConfig.responseJsonSchema
        ? '{"slots":[[0,1],[1,2],[0,2]]}'
        : "Dùng thử 14 ngày.",
    ),
  );
  const answer = await answerChatbotQuestion(chat);
  assert.equal(answer.mode, "gemini");
  assert.equal(answer.retrieval, "gemini");
  assert.equal(answer.reply, "Dùng thử 14 ngày.");
  assert.equal(answer.sources[0].id, "trial");
  const result = await suggestPlaylistSchedule(plan);
  assert.equal(result.source, "gemini");
  assert.equal(result.slots.length, 3);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(
      call.url,
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent",
    );
    assert.equal(call.headers["x-goog-api-key"], "mock-key");
    assert.doesNotMatch(JSON.stringify(call.request), /mock-key|MELO-2026-001/);
  }
  assert.match(calls[0].request.contents[0].parts[0].text, /14 ngày/);
  assert.equal(
    calls[1].request.generationConfig.responseMimeType,
    "application/json",
  );
  assert.equal(
    calls[1].request.generationConfig.responseJsonSchema.properties.slots
      .maxItems,
    3,
  );
});
test("Failed Gemini request and invalid track IDs use local results", async (t) => {
  stub(t, (body) =>
    body.generationConfig.responseJsonSchema
      ? reply('{"slots":[[0,900],[0,2],[0,1]]}')
      : new Response(null, { status: 429 }),
  );
  assert.equal((await answerChatbotQuestion(chat)).mode, "graph-extractive");
  assert.equal((await suggestPlaylistSchedule(plan)).source, "rule-fallback");
});
test("No key means no provider request", async (t) => {
  const calls = stub(t, () => reply("unexpected"));
  config.geminiApiKey = null;
  assert.equal((await answerChatbotQuestion(chat)).mode, "graph-extractive");
  assert.equal((await suggestPlaylistSchedule(plan)).source, "rule-fallback");
  assert.equal(calls.length, 0);
});

test("Gemini embedding uses separate query and document inputs and validates dimensions", async (t) => {
  const { createGeminiEmbedding } = await import("../src/config/embedding.ts");
  const requests = [];
  const previous = config.geminiApiKey;
  config.geminiApiKey = "mock-key";
  t.after(() => {
    config.geminiApiKey = previous;
  });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(
      url,
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent",
    );
    assert.equal(options.headers["x-goog-api-key"], "mock-key");
    const body = JSON.parse(options.body);
    assert.equal(body.outputDimensionality, 768);
    requests.push(body.content.parts[0].text);
    return Response.json({
      embedding: { values: Array(requests.length === 3 ? 32 : 768).fill(0.1) },
    });
  });
  await createGeminiEmbedding("14 ngày", "Dùng thử");
  await createGeminiEmbedding("Bao nhiêu ngày?");
  assert.deepEqual(requests, [
    "title: Dùng thử | text: 14 ngày",
    "task: question answering | query: Bao nhiêu ngày?",
  ]);
  await assert.rejects(createGeminiEmbedding("bad"), /không hợp lệ/);
});
