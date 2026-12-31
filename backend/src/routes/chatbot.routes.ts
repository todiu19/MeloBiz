import express, { Router } from "express";
import {
  chatController,
  getChatbotStatusController,
  scheduleSuggestController,
  tagTrackController,
} from "../controllers/chatbot.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { createRateLimiter } from "../middleware/security.middleware.js";

const chatLimiter = createRateLimiter({
  keyPrefix: "ai-chat",
  max: 20,
  windowSeconds: 60,
  message: "Bạn gửi câu hỏi hơi nhanh. Vui lòng thử lại sau 1 phút.",
});

const playlistAiLimiter = createRateLimiter({
  keyPrefix: "ai-playlist",
  max: 10,
  windowSeconds: 60,
  message: "Bạn tạo lịch phát hơi nhanh. Vui lòng thử lại sau 1 phút.",
});

const tagTrackLimiter = createRateLimiter({
  keyPrefix: "ai-tag-track",
  max: 15,
  windowSeconds: 60,
  message: "Bạn gắn nhãn bài hát hơi nhanh. Vui lòng thử lại sau 1 phút.",
});

export const chatbotRouter = Router();

chatbotRouter.get("/status", getChatbotStatusController);
chatbotRouter.post("/chat", chatLimiter, chatController);
chatbotRouter.post(
  "/schedule-suggest",
  playlistAiLimiter,
  scheduleSuggestController,
);
chatbotRouter.post(
  "/tag-track",
  requireAuth,
  tagTrackLimiter,
  express.json({ limit: "25mb" }),
  tagTrackController,
);
