import { config as loadEnv } from "dotenv";
import { fileURLToPath } from "node:url";

// Compose supplies the service endpoints and credentials directly. Only
// native installations have the optional .env.local file.
loadEnv({
  path: [".env.local", ".env"].map(name =>
    fileURLToPath(new URL("../../" + name, import.meta.url)),
  ),
  quiet: true,
});

function parsePort(value: string | undefined): number {
  const parsed = Number(value ?? "4000");
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 4000;
}

function parseBoolean(value: string | undefined, fallback = false): boolean {
  if (value === undefined) return fallback;
  return value.trim().toLowerCase() === "true";
}

function parsePositiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const config = {
  catalogAdmins: new Set((process.env.CATALOG_ADMIN_EMAILS ?? "")
    .split(",").map(email => email.trim().toLowerCase()).filter(Boolean)),
  port: parsePort(process.env.PORT),
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:3001")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  databaseUrl: process.env.DATABASE_URL?.trim() || null,
  databaseSsl: parseBoolean(process.env.DATABASE_SSL),
  seedDemoData: parseBoolean(
    process.env.SEED_DEMO_DATA,
    process.env.NODE_ENV !== "production",
  ),
  jwtSecret: process.env.JWT_SECRET?.trim() || null,
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    null,
  accessTokenMinutes: parsePositiveInteger(
    process.env.ACCESS_TOKEN_MINUTES,
    15,
  ),
  sessionDays: parsePositiveInteger(process.env.SESSION_DAYS, 30),
  sessionCookieName:
    process.env.SESSION_COOKIE_NAME?.trim() || "melobiz_session",
  refreshCookieName:
    process.env.REFRESH_COOKIE_NAME?.trim() || "melobiz_refresh",
  sessionCookieSecure: parseBoolean(
    process.env.SESSION_COOKIE_SECURE,
    process.env.NODE_ENV === "production",
  ),
  trustProxy: parseBoolean(
    process.env.TRUST_PROXY,
    process.env.NODE_ENV === "production",
  ),
  frontendUrl: (process.env.FRONTEND_URL ?? "http://localhost:3001").replace(/\/$/, ""),
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || null,
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || null,
  googleRedirectUri:
    process.env.GOOGLE_REDIRECT_URI?.trim() ||
    "http://localhost:4000/api/v1/auth/google/callback",
  smtpUrl: process.env.SMTP_URL?.trim() || null,
  smtpFrom:
    process.env.SMTP_FROM?.trim() || "MeloBiz <no-reply@melobiz.vn>",
  otpTtlMinutes: parsePositiveInteger(process.env.OTP_TTL_MINUTES, 5),
  redisUrl: process.env.REDIS_URL?.trim() || "redis://127.0.0.1:6379",
  neo4jUrl: (process.env.NEO4J_HTTP_URL?.trim() || "http://127.0.0.1:7474").replace(/\/$/, ""),
  neo4jDatabase: process.env.NEO4J_DATABASE?.trim() || "melobiz",
  neo4jUser: process.env.NEO4J_USER?.trim() || "neo4j",
  neo4jPassword: process.env.NEO4J_PASSWORD?.trim() || "",
  embeddingModel: "gemini-embedding-2",
  embeddingDimensions: 768,
  aiTaggerUrl: (
    process.env.AI_TAGGER_URL?.trim() || "http://127.0.0.1:8000"
  ).replace(/\/$/, ""),
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || null,
  geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.6-flash",
};
