import { config } from "../config/index.js";

type Candidate = {
  finishReason?: string;
  content?: { parts?: Array<{ text?: string; thought?: boolean }> };
};

export async function generateWithGemini(
  prompt: string,
  schema?: Record<string, unknown>,
): Promise<string> {
  const key = config.geminiApiKey;
  if (!key) throw new Error("Chưa cấu hình Gemini.");
  const model = encodeURIComponent(config.geminiModel.replace(/^models\//, ""));
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          maxOutputTokens: 2048,
          ...(schema && {
            responseMimeType: "application/json",
            responseJsonSchema: schema,
          }),
        },
      }),
    },
  );
  if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);
  const data = (await response.json()) as { candidates?: Candidate[] };
  const candidate = data.candidates?.[0];
  const text = candidate?.content?.parts
    ?.filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text)
    .join("")
    .trim();
  if (!text || (candidate?.finishReason && candidate.finishReason !== "STOP"))
    throw new Error("Gemini không trả về câu trả lời hoàn chỉnh.");
  return text;
}
