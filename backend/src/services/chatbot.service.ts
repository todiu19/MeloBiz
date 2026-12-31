import { generateWithGemini } from "./gemini.js";
import { createGeminiEmbedding } from "../config/embedding.js";
import { config } from "../config/index.js";
import { checkNeo4jConnection, isNeo4jConfigured } from "../config/neo4j.js";
import {
  countKnowledgeDocs,
  countGeminiDocs,
  searchKnowledgeGraph,
  type KnowledgeSearchHit,
} from "../data/knowledge-graph.repository.js";
import type { MusicLicense } from "../domain/model/license.js";
import type { ChatbotQueryDto } from "../validators/chatbot.validator.js";
import { checkAudioTaggerHealth } from "./audio-tagger.service.js";
import { findLicense } from "./license.service.js";

const LICENSE_CODE_PATTERN = /\bMELO-\d{4}-[A-Z0-9-]+\b/i;
const TAX_CODE_PATTERN = /\b\d{10}(?:-\d{3})?\b/;

export interface ChatbotAnswer {
  reply: string;
  mode: "gemini" | "graph-extractive";
  model: string | null;
  retrieval: "none" | "gemini" | "keyword";
  embeddingModel: string | null;
  embeddingDimensions: number;
  sources: Array<{
    id: string;
    title: string;
    category: string;
    url: string | null;
    score: number;
    topics: string[];
    relatedTitles: string[];
  }>;
  license: MusicLicense | null;
}

function extractLookupCode(message: string): string | null {
  const licenseMatch = message.match(LICENSE_CODE_PATTERN);
  if (licenseMatch) return licenseMatch[0].toUpperCase();
  const taxMatch = message.match(TAX_CODE_PATTERN);
  if (taxMatch) return taxMatch[0];
  return null;
}

function formatLicenseText(license: MusicLicense): string {
  const statusMap = {
    active: "Đang hiệu lực",
    expired: "Đã hết hạn",
    revoked: "Đã thu hồi",
  } as const;

  return [
    `Giấy phép ${license.code}:`,
    `- Doanh nghiệp: ${license.businessName}`,
    `- Điểm phát: ${license.locationName}`,
    `- Phạm vi: ${license.scope}`,
    `- Trạng thái: ${statusMap[license.status]}`,
    `- Hiệu lực: ${license.validFrom} → ${license.validUntil}`,
  ].join("\n");
}

function buildPrompt(
  input: ChatbotQueryDto,
  hits: KnowledgeSearchHit[],
): string {
  const contextBlocks = hits.map(
    (hit, idx) =>
      `[${idx + 1}] ${hit.title} (score: ${hit.score.toFixed(3)}, chủ đề: ${hit.topics.join(", ") || "chung"}, liên quan: ${hit.relatedTitles.join(", ") || "không"})\n${hit.content}`,
  );

  const historyBlock =
    input.history.length > 0
      ? `\nLỊCH SỬ HỘI THOẠI GẦN ĐÂY:\n${input.history
          .filter((m) => !extractLookupCode(m.content))
          .map(
            (m) => `${m.role === "user" ? "Khách" : "MeloBiz"}: ${m.content}`,
          )
          .join("\n")}`
      : "";

  return [
    "Bạn là trợ lý tư vấn của MeloBiz — nền tảng nhạc bản quyền cho không gian kinh doanh tại Việt Nam.",
    "Chỉ trả lời dựa trên NGỮ CẢNH TÀI LIỆU dưới đây. Không tự bịa giá, mã giấy phép hay tính năng không có trong ngữ cảnh.",
    "Trả lời bằng tiếng Việt ngắn gọn, rõ ràng, thân thiện. Nếu thiếu dữ liệu để trả lời, hãy nói rõ mình chưa có thông tin. Không đề cập tên công nghệ nội bộ.",
    "\nNGỮ CẢNH TỪ KHO TÀI LIỆU:",
    contextBlocks.length > 0
      ? contextBlocks.join("\n\n")
      : "(Chưa có tài liệu phù hợp trong Neo4j)",
    historyBlock,
    `\nCÂU HỎI CỦA KHÁCH:\n${input.message}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function buildExtractiveReply(
  hits: KnowledgeSearchHit[],
  license: MusicLicense | null,
  lookupAttempted: string | null,
): string {
  const parts: string[] = [];

  if (license) {
    parts.push(formatLicenseText(license));
  } else if (lookupAttempted) {
    parts.push(
      `Không tìm thấy giấy phép phù hợp với mã "${lookupAttempted}". Bạn có thể kiểm tra lại tại trang /giay-phep.`,
    );
  }

  if (hits.length > 0) {
    parts.push(
      "Thông tin liên quan từ hệ thống MeloBiz:\n" +
        hits
          .slice(0, 3)
          .map((hit) => `• ${hit.title}: ${hit.content}`)
          .join("\n"),
    );
  } else if (!license && !lookupAttempted) {
    parts.push(
      "Mình chưa có thông tin phù hợp. Bạn có thể hỏi về dịch vụ MeloBiz, bản quyền âm nhạc hoặc tra cứu mã giấy phép.",
    );
  }

  return parts.join("\n\n");
}

export async function getChatbotStatus() {
  const [neo4jConnected, taggerHealth] = await Promise.all([
    checkNeo4jConnection(),
    checkAudioTaggerHealth(),
  ]);

  let documentCount = 0;
  if (neo4jConnected) {
    documentCount = await countKnowledgeDocs().catch(() => 0);
  }

  return {
    neo4jConfigured: isNeo4jConfigured(),
    neo4jConnected,
    vectorDocumentCount: neo4jConnected
      ? await countGeminiDocs().catch(() => 0)
      : 0,
    embeddingModel: config.embeddingModel,
    embeddingDimensions: config.embeddingDimensions,
    geminiConfigured: Boolean(config.geminiApiKey),
    playlistModel: config.geminiApiKey ? config.geminiModel : null,
    aiTaggerConnected: taggerHealth.connected,
    aiTaggerModelLoaded: taggerHealth.modelLoaded,
    documentCount,
    generatorMode: config.geminiApiKey ? "gemini" : "graph-extractive",
    chatModel: config.geminiApiKey ? config.geminiModel : null,
  };
}

export async function answerChatbotQuestion(
  input: ChatbotQueryDto,
): Promise<ChatbotAnswer> {
  const lookupCode = extractLookupCode(input.message);
  const license = lookupCode ? ((await findLicense(lookupCode)) ?? null) : null;

  let hits: KnowledgeSearchHit[] = [];
  let retrieval: "none" | "gemini" | "keyword" = "none";
  if (!lookupCode && isNeo4jConfigured()) {
    if (config.geminiApiKey) {
      try {
        if (await countGeminiDocs()) {
          const vector = await createGeminiEmbedding(input.message);
          const candidates = await searchKnowledgeGraph(vector);
          const minimumScore = Math.max(
            0.69,
            (candidates[0]?.score ?? 0) - 0.06,
          );
          hits = candidates.filter((hit) => hit.score >= minimumScore);
          if (hits.length) retrieval = "gemini";
        }
      } catch {
        console.warn(
          "Không thể tìm kiếm bằng vector Gemini, chuyển sang từ khóa.",
        );
      }
    }
    if (!hits.length) {
      try {
        const matches = await searchKnowledgeGraph(input.message);
        hits = matches.filter(
          (hit) => hit.score >= (matches[0]?.score ?? 0) * 0.6,
        );
        retrieval = "keyword";
      } catch (error) {
        console.error("Neo4j keyword search error:", error);
      }
    }
  }

  let generatedReply: string | undefined;
  if (config.geminiApiKey && hits.length > 0 && !lookupCode) {
    try {
      generatedReply = await generateWithGemini(buildPrompt(input, hits));
    } catch {
      console.warn(
        "Gemini không phản hồi hợp lệ, dùng trích dẫn từ kho tài liệu.",
      );
    }
  }

  const reply =
    generatedReply ?? buildExtractiveReply(hits, license, lookupCode);
  const legalNote = hits[0]?.id.startsWith("law:")
    ? "\n\nPhạm vi áp dụng phụ thuộc vào tác phẩm, bản ghi và quyền đã được cấp theo hợp đồng. Hãy đối chiếu văn bản gốc trước khi áp dụng."
    : "";
  return {
    reply: reply + legalNote,
    mode: generatedReply ? "gemini" : "graph-extractive",
    model: generatedReply ? config.geminiModel : null,
    retrieval,
    embeddingModel: retrieval === "gemini" ? config.embeddingModel : null,
    embeddingDimensions:
      retrieval === "gemini" ? config.embeddingDimensions : 0,
    sources: hits.map((hit) => ({
      id: hit.id,
      title: hit.title,
      category: hit.category,
      url: hit.url,
      score: Number(hit.score.toFixed(4)),
      topics: hit.topics,
      relatedTitles: hit.relatedTitles,
    })),
    license,
  };
}
