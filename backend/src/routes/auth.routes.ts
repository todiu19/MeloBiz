import { Router } from "express";
import {
  completeEmailOnboarding,
  completeGoogleOnboarding,
  getCurrentUser,
  getEmailOnboarding,
  getGoogleOnboarding,
  getSessions,
  handleGoogleCallback,
  logout,
  logoutAll,
  refreshSession,
  requestEmailOtp,
  revokeSession,
  startGoogleAuth,
  verifyEmailOtpCode,
} from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { createRateLimiter } from "../middleware/security.middleware.js";

const refreshLimiter = createRateLimiter({
  keyPrefix: "auth-refresh",
  max: 30,
  windowSeconds: 60,
  message: "Quá nhiều yêu cầu làm mới phiên. Vui lòng thử lại sau.",
});

export const authRouter = Router();

authRouter.get("/google", startGoogleAuth);
authRouter.get("/google/callback", handleGoogleCallback);
authRouter.get("/google/onboarding", getGoogleOnboarding);
authRouter.post("/google/complete", completeGoogleOnboarding);
authRouter.post("/email/request-otp", requestEmailOtp);
authRouter.post("/email/verify-otp", verifyEmailOtpCode);
authRouter.get("/email/onboarding", getEmailOnboarding);
authRouter.post("/email/complete", completeEmailOnboarding);
authRouter.post("/refresh", refreshLimiter, refreshSession);
authRouter.get("/me", requireAuth, getCurrentUser);
authRouter.get("/sessions", requireAuth, getSessions);
authRouter.delete("/sessions/:sessionId", requireAuth, revokeSession);
authRouter.post("/logout", logout);
authRouter.post("/logout-all", requireAuth, logoutAll);
