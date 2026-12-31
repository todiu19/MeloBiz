import { Router } from "express";
import {
  getPricingController,
  submitContactController,
} from "../controllers/public.controller.js";
import { createRateLimiter } from "../middleware/security.middleware.js";

const contactLimiter = createRateLimiter({
  keyPrefix: "contact",
  max: 5,
  windowSeconds: 600,
  message: "Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau 10 phút.",
});

export const publicRouter = Router();

publicRouter.get("/pricing", getPricingController);
publicRouter.post("/contact", contactLimiter, submitContactController);
