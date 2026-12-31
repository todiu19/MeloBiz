import { catalogRole } from "./catalog-access.js";
import { randomUUID } from "node:crypto";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { config } from "../config/index.js";
import {
  REFRESH_JWT_AUDIENCE,
  SESSION_JWT_AUDIENCE,
  SESSION_JWT_ISSUER,
} from "../constants/auth.constants.js";
import type {
  CreateGoogleUserInput,
  CreateUserInput,
  PublicUserDto,
  SessionDto,
} from "../domain/dto/auth.dto.js";
import type { User } from "../domain/model/user.js";
import type { GoogleProfile } from "../types/google-profile.js";
import * as sessionRepository from "../data/session.repository.js";
import * as userRepository from "../data/user.repository.js";
import { sha256 } from "../utils/crypto.utils.js";

export const DuplicateEmailError = userRepository.DuplicateEmailError;

export interface AuthTokenPair {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

type AccessPayload = JwtPayload & {
  sid?: string;
  bid?: string;
  role?: string;
};

type RefreshPayload = JwtPayload & {
  sid?: string;
};

function requireSecrets() {
  if (!config.jwtSecret || !config.jwtRefreshSecret) {
    throw new Error(
      "JWT_SECRET chưa được cấu hình. Kiểm tra .env gốc (Docker) hoặc backend/.env.local (npm).",
    );
  }
  return {
    accessSecret: config.jwtSecret,
    refreshSecret: config.jwtRefreshSecret,
  };
}

function hashToken(token: string) {
  return sha256(token);
}

function signAccessToken(user: User, sessionId: string): string {
  const { accessSecret } = requireSecrets();
  return jwt.sign(
    {
      sid: sessionId,
      bid: user.businessId,
      role: user.role,
    },
    accessSecret,
    {
      subject: user.id,
      jwtid: randomUUID(),
      issuer: SESSION_JWT_ISSUER,
      audience: SESSION_JWT_AUDIENCE,
      expiresIn: config.accessTokenMinutes * 60,
      algorithm: "HS256",
    },
  );
}

function signRefreshToken(userId: string, sessionId: string): string {
  const { refreshSecret } = requireSecrets();
  return jwt.sign(
    { sid: sessionId },
    refreshSecret,
    {
      subject: userId,
      jwtid: randomUUID(),
      issuer: SESSION_JWT_ISSUER,
      audience: REFRESH_JWT_AUDIENCE,
      expiresIn: config.sessionDays * 24 * 60 * 60,
      algorithm: "HS256",
    },
  );
}

export function findUserByEmail(email: string): Promise<User | undefined> {
  return userRepository.findUserByEmail(email);
}

export function findOrLinkGoogleUser(
  identity: GoogleProfile,
): Promise<User | undefined> {
  return userRepository.findOrLinkGoogleUser(identity);
}

export function createGoogleUser(input: CreateGoogleUserInput): Promise<User> {
  return userRepository.createGoogleUser(input);
}

export function createUser(input: CreateUserInput): Promise<User> {
  return userRepository.createUser(input);
}

export async function createSession(
  user: User,
  meta: sessionRepository.SessionRecordMeta = {},
): Promise<AuthTokenPair> {
  const sessionId = randomUUID();
  const expiresInSeconds = config.sessionDays * 24 * 60 * 60;
  const accessToken = signAccessToken(user, sessionId);
  const refreshToken = signRefreshToken(user.id, sessionId);

  await sessionRepository.createSessionRecord(
    sessionId,
    user.id,
    hashToken(refreshToken),
    expiresInSeconds,
    meta,
  );

  return { accessToken, refreshToken, sessionId };
}

export type VerifyAccessResult =
  | { ok: true; user: User; sessionId: string }
  | { ok: false; reason: "expired" | "invalid" };

export async function verifySessionToken(
  token: string,
): Promise<VerifyAccessResult> {
  if (!config.jwtSecret) return { ok: false, reason: "invalid" };

  let payload: AccessPayload;
  try {
    const verified = jwt.verify(token, config.jwtSecret, {
      issuer: SESSION_JWT_ISSUER,
      audience: SESSION_JWT_AUDIENCE,
      algorithms: ["HS256"],
    });
    if (typeof verified === "string") {
      return { ok: false, reason: "invalid" };
    }
    payload = verified as AccessPayload;
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return { ok: false, reason: "expired" };
    }
    return { ok: false, reason: "invalid" };
  }

  if (typeof payload.sub !== "string" || typeof payload.sid !== "string") {
    return { ok: false, reason: "invalid" };
  }

  const active = await sessionRepository.isSessionActive(
    payload.sid,
    payload.sub,
  );
  if (!active) {
    return { ok: false, reason: "invalid" };
  }

  const user = await userRepository.findUserById(payload.sub);
  if (!user) {
    return { ok: false, reason: "invalid" };
  }

  return { ok: true, user, sessionId: payload.sid };
}

export async function rotateRefreshSession(
  refreshToken: string,
  meta: sessionRepository.SessionRecordMeta = {},
): Promise<(AuthTokenPair & { user: User }) | undefined> {
  if (!config.jwtRefreshSecret) return undefined;

  let payload: RefreshPayload;
  try {
    const verified = jwt.verify(refreshToken, config.jwtRefreshSecret, {
      issuer: SESSION_JWT_ISSUER,
      audience: REFRESH_JWT_AUDIENCE,
      algorithms: ["HS256"],
    });
    if (typeof verified === "string") return undefined;
    payload = verified as RefreshPayload;
  } catch {
    return undefined;
  }

  if (typeof payload.sub !== "string" || typeof payload.sid !== "string") {
    return undefined;
  }

  const session = await sessionRepository.findSessionForRefresh(
    payload.sid,
    payload.sub,
  );
  if (!session) return undefined;

  const presentedHash = hashToken(refreshToken);
  if (session.tokenHash !== presentedHash) {
    // Phát hiện reuse refresh token: thu hồi session ngay lập tức để bảo vệ tài khoản.
    await sessionRepository.revokeSessionById(session.id, session.userId);
    return undefined;
  }

  const user = await userRepository.findUserById(session.userId);
  if (!user) return undefined;

  const expiresInSeconds = config.sessionDays * 24 * 60 * 60;
  const nextRefreshToken = signRefreshToken(user.id, session.id);
  const rotated = await sessionRepository.rotateSessionRecord(
    session.id,
    presentedHash,
    hashToken(nextRefreshToken),
    expiresInSeconds,
    meta,
  );
  if (!rotated) return undefined;

  const nextAccessToken = signAccessToken(user, session.id);
  return {
    accessToken: nextAccessToken,
    refreshToken: nextRefreshToken,
    sessionId: session.id,
    user,
  };
}

export async function revokeFromCookies(tokens: {
  accessToken?: string;
  refreshToken?: string;
}): Promise<void> {
  if (tokens.refreshToken) {
    await sessionRepository.revokeSessionByTokenHash(
      hashToken(tokens.refreshToken),
    );
  }
  if (tokens.accessToken && config.jwtSecret) {
    try {
      const payload = jwt.verify(tokens.accessToken, config.jwtSecret, {
        issuer: SESSION_JWT_ISSUER,
        audience: SESSION_JWT_AUDIENCE,
        algorithms: ["HS256"],
        ignoreExpiration: true,
      }) as AccessPayload;
      if (typeof payload.sid === "string" && typeof payload.sub === "string") {
        await sessionRepository.revokeSessionById(payload.sid, payload.sub);
      }
    } catch {
      // Bỏ qua token không hợp lệ khi đăng xuất.
    }
  }
}

export async function listUserSessions(
  userId: string,
  currentSessionId?: string,
): Promise<SessionDto[]> {
  const sessions = await sessionRepository.listActiveSessions(userId);
  return sessions.map((session) => ({
    ...session,
    isCurrent: session.id === currentSessionId,
  }));
}

export function revokeUserSession(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  return sessionRepository.revokeSessionById(sessionId, userId);
}

export function revokeAllUserSessions(userId: string): Promise<void> {
  return sessionRepository.revokeAllUserSessions(userId);
}

export function recordLogin(userId: string): Promise<void> {
  return userRepository.recordLogin(userId);
}

export async function toPublicUser(user: User): Promise<PublicUserDto> {
  return {
    id: user.id,
    canManageCatalog: Boolean(await catalogRole(user)),
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    businessName: user.businessName,
    createdAt: user.createdAt,
  };
}
