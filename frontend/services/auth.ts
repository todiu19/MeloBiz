import type {
  AccountOverview,
  AuthSessionItem,
  BusinessLocation,
  BusinessProfile,
  CurrentUser,
  CurrentUserResponse,
} from "@/types/auth";

export const apiUrl = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1"
).replace(/\/$/, "");

type ApiEnvelope<T> = {
  success: boolean;
  data?: T;
  code?: string;
  message?: string;
};

let refreshInFlight: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(`${apiUrl}/auth/refresh`, {
      method: "POST",
      credentials: "include",
    })
      .then((response) => response.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export async function authFetch(
  path: string,
  init: RequestInit = {},
  allowRefresh = true,
): Promise<Response> {
  const response = await fetch(`${apiUrl}${path}`, {
    ...init,
    credentials: "include",
  });

  if (response.status === 401 && allowRefresh && path !== "/auth/refresh") {
    let code: string | undefined;
    try {
      const clone = (await response.clone().json()) as { code?: string };
      code = clone.code;
    } catch {
      code = undefined;
    }

    if (code === "TOKEN_EXPIRED" || code === "TOKEN_MISSING") {
      const refreshed = await tryRefreshSession();
      if (refreshed) {
        return fetch(`${apiUrl}${path}`, {
          ...init,
          credentials: "include",
        });
      }
    }
  }

  return response;
}

async function readJson<T>(
  response: Response,
  fallbackMessage: string,
): Promise<T> {
  const result = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !result.success) {
    throw new Error(result.message ?? fallbackMessage);
  }
  return result.data as T;
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const response = await authFetch("/auth/me");
  if (response.status === 401) return null;
  if (!response.ok) {
    throw new Error("Không thể đọc thông tin tài khoản.");
  }
  const result = (await response.json()) as CurrentUserResponse;
  return result.data?.user ?? null;
}

export async function getAccountOverview(): Promise<AccountOverview | null> {
  const response = await authFetch("/account/overview");
  if (response.status === 401) return null;
  return readJson<AccountOverview>(
    response,
    "Không thể tải tổng quan tài khoản.",
  );
}

export async function updateProfile(input: {
  name: string;
  phone?: string;
}): Promise<CurrentUser> {
  const response = await authFetch("/account/profile", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ user: CurrentUser }>(
    response,
    "Không thể cập nhật thông tin cá nhân.",
  );
  return data.user;
}

export async function updateBusiness(input: {
  legalName: string;
  displayName: string;
  taxCode?: string;
  billingEmail?: string;
  phone?: string;
  addressLine?: string;
  city?: string;
}): Promise<BusinessProfile> {
  const response = await authFetch("/account/business", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ business: BusinessProfile }>(
    response,
    "Không thể cập nhật thông tin doanh nghiệp.",
  );
  return data.business;
}

export async function createLocation(input: {
  name: string;
  addressLine: string;
  city: string;
  code?: string;
  industrySlug?: string;
}): Promise<BusinessLocation> {
  const response = await authFetch("/account/locations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return readJson<BusinessLocation>(response, "Không thể thêm điểm phát.");
}

export async function listSessions(): Promise<AuthSessionItem[]> {
  const response = await authFetch("/auth/sessions");
  return readJson<AuthSessionItem[]>(
    response,
    "Không thể tải danh sách phiên đăng nhập.",
  );
}

export async function revokeSession(sessionId: string): Promise<void> {
  const response = await authFetch(
    `/auth/sessions/${encodeURIComponent(sessionId)}`,
    { method: "DELETE" },
  );
  if (!response.ok) {
    const body = (await response.json()) as { message?: string };
    throw new Error(body.message ?? "Không thể thu hồi phiên đăng nhập.");
  }
}

export async function logout(): Promise<void> {
  const response = await fetch(`${apiUrl}/auth/logout`, {
    method: "POST",
    credentials: "include",
  });
  if (!response.ok) {
    throw new Error("Không thể đăng xuất. Vui lòng thử lại.");
  }
}

export async function logoutAll(): Promise<void> {
  const response = await authFetch("/auth/logout-all", { method: "POST" });
  if (!response.ok) {
    throw new Error("Không thể đăng xuất khỏi tất cả thiết bị.");
  }
}
