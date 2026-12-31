import type { CookieOptions, Response } from "express";
import { config } from "../config/index.js";
import { REFRESH_COOKIE_PATH } from "../constants/auth.constants.js";

function baseCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: config.sessionCookieSecure,
    sameSite: "lax",
    path: "/",
  };
}

function refreshCookieOptions(): CookieOptions {
  return {
    ...baseCookieOptions(),
    path: REFRESH_COOKIE_PATH,
  };
}

export function setAuthCookies(
  response: Response,
  tokens: { accessToken: string; refreshToken: string },
): void {
  response.cookie(config.sessionCookieName, tokens.accessToken, {
    ...baseCookieOptions(),
    maxAge: config.accessTokenMinutes * 60 * 1000,
  });
  response.cookie(config.refreshCookieName, tokens.refreshToken, {
    ...refreshCookieOptions(),
    maxAge: config.sessionDays * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(response: Response): void {
  response.clearCookie(config.sessionCookieName, baseCookieOptions());
  response.clearCookie(config.refreshCookieName, refreshCookieOptions());
}

export function setSessionCookie(response: Response, token: string): void {
  response.cookie(config.sessionCookieName, token, {
    ...baseCookieOptions(),
    maxAge: config.accessTokenMinutes * 60 * 1000,
  });
}

export function clearSessionCookie(response: Response): void {
  clearAuthCookies(response);
}

export function setTemporaryCookie(
  response: Response,
  name: string,
  value: string,
  maxAge: number,
): void {
  response.cookie(name, value, { ...baseCookieOptions(), maxAge });
}

export function clearTemporaryCookie(response: Response, name: string): void {
  response.clearCookie(name, baseCookieOptions());
}
