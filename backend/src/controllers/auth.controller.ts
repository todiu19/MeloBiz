import type { Request, Response } from "express";
import {
  EMAIL_ONBOARDING_COOKIE,
  GOOGLE_ONBOARDING_COOKIE,
  GOOGLE_STATE_COOKIE,
  GOOGLE_STATE_MAX_AGE_MS,
  ONBOARDING_MAX_AGE_MS,
} from "../constants/auth.constants.js";
import {
  createGoogleUser,
  createSession,
  createUser,
  DuplicateEmailError,
  findOrLinkGoogleUser,
  findUserByEmail,
  listUserSessions,
  recordLogin,
  revokeAllUserSessions,
  revokeFromCookies,
  revokeUserSession,
  rotateRefreshSession,
  toPublicUser,
} from "../services/auth.service.js";
import { config } from "../config/index.js";
import {
  clearAuthCookies,
  clearTemporaryCookie,
  setAuthCookies,
  setTemporaryCookie,
} from "../utils/session-cookie.utils.js";
import {
  createGoogleAuthorization,
  createOnboardingToken,
  exchangeGoogleCode,
  readOnboardingToken,
} from "../services/google-oauth.service.js";
import {
  createEmailOnboardingToken,
  discardEmailOtp,
  issueEmailOtp,
  OtpRateLimitError,
  readEmailOnboardingToken,
  sendEmailOtp,
  verifyEmailOtp,
} from "../services/email-otp.service.js";
import { getStringParam } from "../utils/request.utils.js";
import {
  validateOnboarding,
  validateRequestEmailOtp,
  validateVerifyEmailOtp,
} from "../validators/auth.validator.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sessionMeta(request: Request) {
  return {
    ipAddress: request.ip ?? null,
    userAgent: request.get("user-agent") ?? null,
  };
}

export function startGoogleAuth(_request: Request, response: Response) {
  try {
    const authorization = createGoogleAuthorization();
    setTemporaryCookie(
      response,
      GOOGLE_STATE_COOKIE,
      authorization.stateToken,
      GOOGLE_STATE_MAX_AGE_MS,
    );
    response.redirect(authorization.url);
  } catch {
    response.redirect(
      `${config.frontendUrl}/dang-nhap?oauth_error=not_configured`,
    );
  }
}

export async function handleGoogleCallback(
  request: Request,
  response: Response,
) {
  const code = typeof request.query.code === "string" ? request.query.code : "";
  const state =
    typeof request.query.state === "string" ? request.query.state : "";
  const stateToken = request.cookies?.[GOOGLE_STATE_COOKIE];

  if (!code || !state || typeof stateToken !== "string") {
    response.redirect(`${config.frontendUrl}/dang-nhap?oauth_error=invalid`);
    return;
  }

  try {
    const identity = await exchangeGoogleCode({ code, state, stateToken });
    clearTemporaryCookie(response, GOOGLE_STATE_COOKIE);
    const user = await findOrLinkGoogleUser(identity);

    if (user) {
      const tokens = await createSession(user, sessionMeta(request));
      await recordLogin(user.id);
      setAuthCookies(response, tokens);
      response.redirect(`${config.frontendUrl}/app`);
      return;
    }

    setTemporaryCookie(
      response,
      GOOGLE_ONBOARDING_COOKIE,
      createOnboardingToken(identity),
      ONBOARDING_MAX_AGE_MS,
    );
    response.redirect(`${config.frontendUrl}/hoan-tat-dang-ky?source=google`);
  } catch (error) {
    console.error("Google OAuth callback error:", error);
    clearTemporaryCookie(response, GOOGLE_STATE_COOKIE);
    response.redirect(`${config.frontendUrl}/dang-nhap?oauth_error=failed`);
  }
}

export function getGoogleOnboarding(request: Request, response: Response) {
  const token = request.cookies?.[GOOGLE_ONBOARDING_COOKIE];
  const identity =
    typeof token === "string" ? readOnboardingToken(token) : undefined;
  if (!identity) {
    response.status(401).json({
      success: false,
      message: "Phiên đăng ký Google đã hết hạn.",
    });
    return;
  }
  response.json({
    success: true,
    data: {
      email: identity.email,
      name: identity.name,
      picture: identity.picture,
    },
  });
}

export async function completeGoogleOnboarding(
  request: Request,
  response: Response,
) {
  const token = request.cookies?.[GOOGLE_ONBOARDING_COOKIE];
  const identity =
    typeof token === "string" ? readOnboardingToken(token) : undefined;
  if (!identity) {
    response.status(401).json({
      success: false,
      message: "Phiên đăng ký Google đã hết hạn.",
    });
    return;
  }

  const onboarding = validateOnboarding(request.body);
  if (!onboarding) {
    response.status(400).json({
      success: false,
      message: "Vui lòng nhập đầy đủ thông tin.",
    });
    return;
  }
  try {
    const user = await createGoogleUser({
      identity,
      ...onboarding,
    });
    const tokens = await createSession(user, sessionMeta(request));
    await recordLogin(user.id);
    clearTemporaryCookie(response, GOOGLE_ONBOARDING_COOKIE);
    setAuthCookies(response, tokens);
    response.status(201).json({
      success: true,
      message: "Hoàn tất tài khoản thành công.",
      data: { user: await toPublicUser(user) },
    });
  } catch (error) {
    if (error instanceof DuplicateEmailError) {
      response.status(409).json({ success: false, message: error.message });
      return;
    }
    throw error;
  }
}

export async function requestEmailOtp(request: Request, response: Response) {
  const input = validateRequestEmailOtp(request.body);
  if (!input) {
    response.status(400).json({
      success: false,
      message: "Vui lòng nhập email hợp lệ.",
    });
    return;
  }
  try {
    const otp = await issueEmailOtp(input.email, request.ip);
    try {
      await sendEmailOtp(input.email, otp.code);
    } catch (error) {
      await discardEmailOtp(input.email, otp.code);
      throw error;
    }
    response.json({
      success: true,
      message: "Mã OTP đã được gửi. Mã có hiệu lực trong vài phút.",
    });
  } catch (error) {
    if (error instanceof OtpRateLimitError) {
      response.status(429).json({ success: false, message: error.message });
      return;
    }
    console.error("Email OTP delivery error:", error);
    response.status(503).json({
      success: false,
      message: "Chưa thể gửi email OTP. Vui lòng kiểm tra cấu hình SMTP.",
    });
  }
}

export async function verifyEmailOtpCode(request: Request, response: Response) {
  const input = validateVerifyEmailOtp(request.body);
  if (!input) {
    response.status(400).json({
      success: false,
      message: "Email hoặc mã OTP không hợp lệ.",
    });
    return;
  }

  if (!(await verifyEmailOtp(input.email, input.code))) {
    response.status(401).json({
      success: false,
      message: "Mã OTP không đúng, đã hết hạn hoặc đã được sử dụng.",
    });
    return;
  }

  const user = await findUserByEmail(input.email);
  if (!user) {
    setTemporaryCookie(
      response,
      EMAIL_ONBOARDING_COOKIE,
      createEmailOnboardingToken(input.email),
      ONBOARDING_MAX_AGE_MS,
    );
    response.json({
      success: true,
      message: "Email đã được xác minh.",
      data: { requiresOnboarding: true },
    });
    return;
  }

  const [tokens] = await Promise.all([
    createSession(user, sessionMeta(request)),
    recordLogin(user.id),
  ]);
  setAuthCookies(response, tokens);

  response.json({
    success: true,
    message: "Đăng nhập thành công.",
    data: { user: await toPublicUser(user) },
  });
}

export function getEmailOnboarding(request: Request, response: Response) {
  const token = request.cookies?.[EMAIL_ONBOARDING_COOKIE];
  const identity =
    typeof token === "string" ? readEmailOnboardingToken(token) : undefined;
  if (!identity) {
    response.status(401).json({
      success: false,
      message: "Phiên xác minh email đã hết hạn.",
    });
    return;
  }
  response.json({ success: true, data: { email: identity.email, name: "" } });
}

export async function completeEmailOnboarding(
  request: Request,
  response: Response,
) {
  const token = request.cookies?.[EMAIL_ONBOARDING_COOKIE];
  const identity =
    typeof token === "string" ? readEmailOnboardingToken(token) : undefined;
  if (!identity) {
    response.status(401).json({
      success: false,
      message: "Phiên xác minh email đã hết hạn.",
    });
    return;
  }
  const onboarding = validateOnboarding(request.body);
  if (!onboarding) {
    response.status(400).json({
      success: false,
      message: "Vui lòng nhập đầy đủ thông tin.",
    });
    return;
  }
  try {
    const user = await createUser({
      ...onboarding,
      email: identity.email,
    });
    const tokens = await createSession(user, sessionMeta(request));
    await recordLogin(user.id);
    clearTemporaryCookie(response, EMAIL_ONBOARDING_COOKIE);
    setAuthCookies(response, tokens);
    response.status(201).json({
      success: true,
      message: "Hoàn tất tài khoản thành công.",
      data: { user: await toPublicUser(user) },
    });
  } catch (error) {
    if (error instanceof DuplicateEmailError) {
      response.status(409).json({ success: false, message: error.message });
      return;
    }
    throw error;
  }
}

export async function refreshSession(request: Request, response: Response) {
  const refreshToken = request.cookies?.[config.refreshCookieName];
  if (typeof refreshToken !== "string") {
    clearAuthCookies(response);
    response.status(401).json({
      success: false,
      code: "REFRESH_MISSING",
      message: "Phiên làm mới không tồn tại. Vui lòng đăng nhập lại.",
    });
    return;
  }

  const rotated = await rotateRefreshSession(refreshToken, sessionMeta(request));
  if (!rotated) {
    clearAuthCookies(response);
    response.status(401).json({
      success: false,
      code: "REFRESH_INVALID",
      message: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
    });
    return;
  }

  setAuthCookies(response, rotated);
  response.json({
    success: true,
    data: { user: await toPublicUser(rotated.user) },
  });
}

export async function getCurrentUser(request: Request, response: Response) {
  response.json({
    success: true,
    data: { user: await toPublicUser(request.authUser!) },
  });
}

export async function getSessions(request: Request, response: Response) {
  const sessions = await listUserSessions(
    request.authUser!.id,
    request.authSessionId,
  );
  response.json({
    success: true,
    data: sessions,
  });
}

export async function revokeSession(request: Request, response: Response) {
  const sessionId = getStringParam(request.params.sessionId);
  if (!UUID_PATTERN.test(sessionId)) {
    response.status(400).json({
      success: false,
      message: "Mã phiên đăng nhập không hợp lệ.",
    });
    return;
  }

  const revoked = await revokeUserSession(request.authUser!.id, sessionId);
  if (!revoked) {
    response.status(404).json({
      success: false,
      message: "Không tìm thấy phiên đăng nhập đang hoạt động.",
    });
    return;
  }

  if (sessionId === request.authSessionId) {
    clearAuthCookies(response);
  }

  response.json({
    success: true,
    message: "Đã thu hồi phiên đăng nhập.",
  });
}

export async function logout(request: Request, response: Response) {
  const accessToken = request.cookies?.[config.sessionCookieName];
  const refreshToken = request.cookies?.[config.refreshCookieName];

  await revokeFromCookies({
    accessToken: typeof accessToken === "string" ? accessToken : undefined,
    refreshToken: typeof refreshToken === "string" ? refreshToken : undefined,
  });

  clearAuthCookies(response);
  response.json({
    success: true,
    message: "Đăng xuất thành công.",
  });
}

export async function logoutAll(request: Request, response: Response) {
  await revokeAllUserSessions(request.authUser!.id);
  clearAuthCookies(response);
  response.json({
    success: true,
    message: "Đã đăng xuất khỏi tất cả thiết bị.",
  });
}
