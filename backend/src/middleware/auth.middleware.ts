import type { NextFunction, Request, Response } from "express";
import { config } from "../config/index.js";
import { verifySessionToken } from "../services/auth.service.js";

export async function requireAuth(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  const token = request.cookies?.[config.sessionCookieName];

  if (typeof token !== "string") {
    response.status(401).json({
      success: false,
      code: "TOKEN_MISSING",
      message: "Bạn chưa đăng nhập.",
    });
    return;
  }

  const verification = await verifySessionToken(token);
  if (!verification.ok) {
    response.status(401).json({
      success: false,
      code: verification.reason === "expired" ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
      message: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.",
    });
    return;
  }

  request.authUser = verification.user;
  request.authSessionId = verification.sessionId;
  next();
}
