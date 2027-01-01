import { catalogRole } from "../services/catalog-access.js";
import path from "node:path";
import type { Request, Response } from "express";
import { predictTrackTags } from "../services/audio-tagger.service.js";
import {
  answerChatbotQuestion,
  getChatbotStatus,
} from "../services/chatbot.service.js";
import { suggestPlaylistSchedule } from "../services/playlist-ai.service.js";
import { validateChatRequest } from "../validators/chatbot.validator.js";
import { validatePlaylistSuggest } from "../validators/playlist-ai.validator.js";

const ALLOWED_AUDIO_MIME: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
};

const MAX_AUDIO_BYTES = 15 * 1024 * 1024;

export async function getChatbotStatusController(
  _request: Request,
  response: Response,
) {
  const status = await getChatbotStatus();
  response.json({
    success: true,
    data: status,
  });
}

export async function chatController(request: Request, response: Response) {
  const input = validateChatRequest(request.body);
  if (!input) {
    response.status(400).json({
      success: false,
      message: "Vui lòng nhập câu hỏi hợp lệ (tối đa 1000 ký tự).",
    });
    return;
  }

  const result = await answerChatbotQuestion(input);
  response.json({
    success: true,
    data: result,
  });
}

export async function scheduleSuggestController(
  request: Request,
  response: Response,
) {
  const input = validatePlaylistSuggest(request.body);
  if (!input) {
    response.status(400).json({
      success: false,
      message:
        "Vui lòng mô tả không gian kinh doanh (từ 5 đến 600 ký tự).",
    });
    return;
  }

  const result = await suggestPlaylistSchedule(input);
  response.json({
    success: true,
    data: result,
  });
}

export async function tagTrackController(request: Request, response: Response) {
  const authUser = request.authUser;
  if (!authUser || (!["owner", "admin", "manager"].includes(authUser.role)
    && !["admin","editor","artist"].includes((await catalogRole(authUser)) ?? ""))) {
    response.status(403).json({
      success: false,
      message: "Bạn không có quyền sử dụng công cụ gắn nhãn bài hát.",
    });
    return;
  }

  const body =
    typeof request.body === "object" && request.body !== null
      ? (request.body as Record<string, unknown>)
      : {};
  const fileName =
    typeof body.fileName === "string" ? path.basename(body.fileName.trim()) : "";
  const audioBase64 =
    typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";

  if (!fileName || !audioBase64) {
    response.status(400).json({
      success: false,
      message: "Vui lòng truyền fileName và audioBase64 hợp lệ.",
    });
    return;
  }

  const ext = path.extname(fileName).toLowerCase();
  const mimeType = ALLOWED_AUDIO_MIME[ext];
  if (!mimeType) {
    response.status(400).json({
      success: false,
      message: "Chỉ hỗ trợ file âm thanh: .mp3, .wav, .m4a, .ogg, .flac.",
    });
    return;
  }

  const cleanBase64 = audioBase64.replace(/^data:audio\/[^;]+;base64,/, "");
  const audioBuffer = Buffer.from(cleanBase64, "base64");
  if (audioBuffer.length === 0 || audioBuffer.length > MAX_AUDIO_BYTES) {
    response.status(400).json({
      success: false,
      message: "File audio rỗng hoặc vượt quá 15 MB.",
    });
    return;
  }

  try {
    const prediction = await predictTrackTags({
      fileName,
      audioBuffer,
      mimeType,
    });
    response.json({
      success: true,
      source: prediction.source,
      data: prediction.data,
    });
  } catch (error) {
    response.status(503).json({
      success: false,
      message: (error as Error).message,
    });
  }
}
