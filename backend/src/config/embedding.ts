import { config } from "./index.js";

export async function createGeminiEmbedding(text: string, title?: string) {
  if (!config.geminiApiKey) throw new Error("Chưa cấu hình Gemini API.");
  const input =
    title === undefined
      ? `task: question answering | query: ${text}`
      : `title: ${title} | text: ${text}`;
  const model = "models/" + config.embeddingModel;
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/${model}:embedContent`,
    {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": config.geminiApiKey,
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model,
        content: { parts: [{ text: input }] },
        outputDimensionality: config.embeddingDimensions,
      }),
    },
  );
  if (!response.ok) throw new Error(`Gemini embedding HTTP ${response.status}`);
  const data = (await response.json()) as { embedding?: { values?: number[] } };
  const vector = data.embedding?.values;
  if (
    !Array.isArray(vector) ||
    vector.length !== config.embeddingDimensions ||
    !vector.every(Number.isFinite) ||
    !vector.some((n) => n !== 0)
  ) {
    throw new Error("Vector Gemini không hợp lệ.");
  }
  return vector;
}
