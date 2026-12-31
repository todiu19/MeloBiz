import type { NextFunction, Request, RequestHandler, Response } from "express";
import { connectRedis, redis } from "../config/redis.js";

export const securityHeaders: RequestHandler = (_request, response, next) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  next();
};

export function createRateLimiter(options: {
  keyPrefix: string;
  max: number;
  windowSeconds: number;
  message: string;
}): RequestHandler {
  return async (request: Request, response: Response, next: NextFunction) => {
    const identifier = request.ip || "unknown";
    const key = `melobiz:rl:${options.keyPrefix}:${identifier}`;

    try {
      await connectRedis();
      const count = Number(
        await redis.eval(
          `
            local count = redis.call('INCR', KEYS[1])
            if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
            return count
          `,
          {
            keys: [key],
            arguments: [String(options.windowSeconds)],
          },
        ),
      );
      response.setHeader("X-RateLimit-Limit", String(options.max));
      response.setHeader(
        "X-RateLimit-Remaining",
        String(Math.max(0, options.max - count)),
      );
      if (count > options.max) {
        response.status(429).json({
          success: false,
          message: options.message,
        });
        return;
      }
    } catch {
      // Nếu Redis tạm gián đoạn, không chặn traffic hợp pháp.
    }

    next();
  };
}
