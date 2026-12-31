"use client";

import { FormEvent, useEffect, useState } from "react";
import {
  createLocation,
  getAccountOverview,
  listSessions,
  logoutAll,
  revokeSession,
  updateBusiness,
  updateProfile,
} from "@/services/auth";
import type {
  AccountOverview,
  AuthSessionItem,
  CurrentUser,
} from "@/types/auth";

function formatDate(iso: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

function summarizeUserAgent(ua: string | null) {
  if (!ua) return "Thiết bị không xác định";
  const browser = /Edg/i.test(ua)
    ? "Edge"
    : /Chrome/i.test(ua)
      ? "Chrome"
      : /Safari/i.test(ua)
        ? "Safari"
        : /Firefox/i.test(ua)
          ? "Firefox"
          : "Trình duyệt";
  const os = /Mac OS/i.test(ua)
    ? "macOS"
    : /Windows/i.test(ua)
      ? "Windows"
      : /iPhone|iPad/i.test(ua)
        ? "iOS"
        : /Android/i.test(ua)
          ? "Android"
          : /Linux/i.test(ua)
            ? "Linux"
            : "Thiết bị khác";
  return `${browser} · ${os}`;
}

export function AccountWorkspace({
  loading,
  message,
  onLogout,
  onUserUpdated,
  user,
}: {
  loading: boolean;
  message: string;
  onLogout: () => Promise<void>;
  onUserUpdated: (user: CurrentUser) => void;
  user: CurrentUser | null;
}) {
  const [overview, setOverview] = useState<AccountOverview | null>(null);
  const [sessions, setSessions] = useState<AuthSessionItem[]>([]);
  const [statusMessage, setStatusMessage] = useState("");
  const [statusKind, setStatusKind] = useState<"ok" | "err">("ok");
  const [busy, setBusy] = useState(false);

  const [profileForm, setProfileForm] = useState({ name: "", phone: "" });
  const [businessForm, setBusinessForm] = useState({
    legalName: "",
    displayName: "",
    taxCode: "",
    billingEmail: "",
    phone: "",
    addressLine: "",
    city: "",
  });
  const [locationForm, setLocationForm] = useState({
    name: "",
    addressLine: "",
    city: "",
    industrySlug: "quan-ca-phe",
  });

  useEffect(() => {
    if (!user) return;
    let active = true;
    void Promise.all([getAccountOverview(), listSessions()])
      .then(([data, activeSessions]) => {
        if (!active) return;
        if (data) {
          setOverview(data);
          setProfileForm({
            name: data.user.name,
            phone: data.user.phone ?? "",
          });
          if (data.business) {
            setBusinessForm({
              legalName: data.business.legalName,
              displayName: data.business.displayName,
              taxCode: data.business.taxCode ?? "",
              billingEmail: data.business.billingEmail ?? "",
              phone: data.business.phone ?? "",
              addressLine: data.business.addressLine ?? "",
              city: data.business.city ?? "",
            });
          }
        }
        setSessions(activeSessions);
      })
      .catch((error: Error) => {
        if (active) {
          setStatusKind("err");
          setStatusMessage(error.message);
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  if (loading && !user) {
    return (
      <section className="player-account-state">
        <span>♪</span>
        <p>Đang tải thông tin tài khoản...</p>
      </section>
    );
  }

  if (!user) {
    return (
      <section className="player-account-state">
        <span>◎</span>
        <small>TÀI KHOẢN MELOBIZ</small>
        <h1>
          Đăng nhập để đồng bộ
          <br />
          không gian của bạn.
        </h1>
        <p>
          {message || "Bạn vẫn có thể nghe thử MeloBiz mà không cần đăng nhập."}
        </p>
        <div>
          <a href="/dang-nhap">
            Đăng nhập <b>→</b>
          </a>
          <a className="soft" href="/app">
            Tiếp tục nghe thử
          </a>
        </div>
      </section>
    );
  }

  const canEditBusiness = user.role === "owner" || user.role === "admin";
  const canAddLocation = ["owner", "admin", "manager"].includes(user.role);

  function notify(kind: "ok" | "err", text: string) {
    setStatusKind(kind);
    setStatusMessage(text);
  }

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const updated = await updateProfile({
        name: profileForm.name,
        phone: profileForm.phone || undefined,
      });
      onUserUpdated(updated);
      notify("ok", "Đã cập nhật thông tin cá nhân.");
    } catch (error) {
      notify("err", (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const updated = await updateBusiness({
        legalName: businessForm.legalName,
        displayName: businessForm.displayName,
        taxCode: businessForm.taxCode || undefined,
        billingEmail: businessForm.billingEmail || undefined,
        phone: businessForm.phone || undefined,
        addressLine: businessForm.addressLine || undefined,
        city: businessForm.city || undefined,
      });
      setOverview((current) =>
        current ? { ...current, business: updated } : current,
      );
      onUserUpdated({ ...user!, businessName: updated.displayName });
      notify("ok", "Đã cập nhật thông tin doanh nghiệp.");
    } catch (error) {
      notify("err", (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const created = await createLocation(locationForm);
      setOverview((current) =>
        current
          ? { ...current, locations: [...current.locations, created] }
          : current,
      );
      setLocationForm({
        name: "",
        addressLine: "",
        city: "",
        industrySlug: "quan-ca-phe",
      });
      notify("ok", `Đã thêm điểm phát "${created.name}".`);
    } catch (error) {
      notify("err", (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeSession(sessionId: string, isCurrent: boolean) {
    setBusy(true);
    try {
      await revokeSession(sessionId);
      if (isCurrent) {
        window.location.href = "/dang-nhap";
        return;
      }
      setSessions((current) => current.filter((item) => item.id !== sessionId));
      notify("ok", "Đã thu hồi phiên đăng nhập.");
    } catch (error) {
      notify("err", (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLogoutAll() {
    setBusy(true);
    try {
      await logoutAll();
      window.location.href = "/dang-nhap";
    } catch (error) {
      notify("err", (error as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="player-account">
      <div className="player-account-heading">
        <div>
          <small>TÀI KHOẢN & DOANH NGHIỆP</small>
          <h1>Không gian của bạn</h1>
          <p>
            Quản lý hồ sơ, doanh nghiệp, điểm phát, giấy phép và các phiên JWT
            cookie đang hoạt động.
          </p>
        </div>
        <div className="player-account-identity">
          <span>{user.name.trim().charAt(0).toUpperCase()}</span>
          <div>
            <strong>{user.name}</strong>
            {user.canManageCatalog && <a href="/admin">Quản trị kho nhạc ↗</a>}
            <small>
              {user.email} · {user.role.toUpperCase()}
            </small>
          </div>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`player-account-message${statusKind === "err" ? " error" : ""}`}
        >
          {statusMessage}
        </div>
      )}

      <div className="player-account-grid account-grid-extended">
        <form
          className="player-account-card account-form-card"
          onSubmit={handleSaveProfile}
        >
          <span className="player-account-label">THÔNG TIN CÁ NHÂN</span>
          <label className="account-field">
            <span>Họ và tên</span>
            <input
              onChange={(e) =>
                setProfileForm({ ...profileForm, name: e.target.value })
              }
              required
              value={profileForm.name}
            />
          </label>
          <label className="account-field">
            <span>Số điện thoại</span>
            <input
              onChange={(e) =>
                setProfileForm({ ...profileForm, phone: e.target.value })
              }
              placeholder="0901 234 567"
              value={profileForm.phone}
            />
          </label>
          <label className="account-field">
            <span>Email đăng nhập</span>
            <input disabled value={user.email} />
          </label>
          <button
            className="account-primary-btn"
            disabled={busy}
            type="submit"
          >
            Lưu hồ sơ
          </button>
        </form>

        <form
          className="player-account-card account-form-card"
          onSubmit={handleSaveBusiness}
        >
          <span className="player-account-label">
            DOANH NGHIỆP {!canEditBusiness && "(Chỉ xem)"}
          </span>
          <label className="account-field">
            <span>Tên hiển thị</span>
            <input
              disabled={!canEditBusiness}
              onChange={(e) =>
                setBusinessForm({
                  ...businessForm,
                  displayName: e.target.value,
                })
              }
              required
              value={businessForm.displayName}
            />
          </label>
          <label className="account-field">
            <span>Tên pháp lý</span>
            <input
              disabled={!canEditBusiness}
              onChange={(e) =>
                setBusinessForm({ ...businessForm, legalName: e.target.value })
              }
              required
              value={businessForm.legalName}
            />
          </label>
          <div className="account-field-row">
            <label className="account-field">
              <span>Mã số thuế</span>
              <input
                disabled={!canEditBusiness}
                onChange={(e) =>
                  setBusinessForm({ ...businessForm, taxCode: e.target.value })
                }
                placeholder="0101234567"
                value={businessForm.taxCode}
              />
            </label>
            <label className="account-field">
              <span>Thành phố</span>
              <input
                disabled={!canEditBusiness}
                onChange={(e) =>
                  setBusinessForm({ ...businessForm, city: e.target.value })
                }
                placeholder="TP. Hồ Chí Minh"
                value={businessForm.city}
              />
            </label>
          </div>
          <label className="account-field">
            <span>Địa chỉ</span>
            <input
              disabled={!canEditBusiness}
              onChange={(e) =>
                setBusinessForm({
                  ...businessForm,
                  addressLine: e.target.value,
                })
              }
              value={businessForm.addressLine}
            />
          </label>
          {canEditBusiness && (
            <button
              className="account-primary-btn"
              disabled={busy}
              type="submit"
            >
              Lưu doanh nghiệp
            </button>
          )}
        </form>

        <article className="player-account-card account-form-card">
          <span className="player-account-label">
            ĐIỂM PHÁT ({overview?.locations.length ?? 0})
          </span>
          <div className="account-list">
            {(overview?.locations ?? []).map((location) => (
              <div className="account-list-item" key={location.id}>
                <div>
                  <strong>{location.name}</strong>
                  <small>
                    {location.code} · {location.addressLine}, {location.city}
                  </small>
                </div>
                <span className="account-badge">{location.status}</span>
              </div>
            ))}
            {(overview?.locations.length ?? 0) === 0 && (
              <p className="account-empty">Chưa có điểm phát nào.</p>
            )}
          </div>

          {canAddLocation && (
            <form className="account-subform" onSubmit={handleAddLocation}>
              <input
                onChange={(e) =>
                  setLocationForm({ ...locationForm, name: e.target.value })
                }
                placeholder="Tên chi nhánh mới"
                required
                value={locationForm.name}
              />
              <input
                onChange={(e) =>
                  setLocationForm({
                    ...locationForm,
                    addressLine: e.target.value,
                  })
                }
                placeholder="Địa chỉ"
                required
                value={locationForm.addressLine}
              />
              <input
                onChange={(e) =>
                  setLocationForm({ ...locationForm, city: e.target.value })
                }
                placeholder="Tỉnh / Thành phố"
                required
                value={locationForm.city}
              />
              <button
                className="account-primary-btn"
                disabled={busy}
                type="submit"
              >
                + Thêm điểm phát
              </button>
            </form>
          )}
        </article>

        <article className="player-account-card account-form-card">
          <span className="player-account-label">
            GIẤY PHÉP & GÓI DỊCH VỤ
          </span>
          <div className="account-list">
            {(overview?.licenses ?? []).map((license) => (
              <div className="account-list-item" key={license.code}>
                <div>
                  <strong>{license.code}</strong>
                  <small>
                    {license.locationName} · {license.validFrom} →{" "}
                    {license.validUntil}
                  </small>
                </div>
                <span
                  className={`account-badge${license.status === "active" ? " ok" : ""}`}
                >
                  {license.status}
                </span>
              </div>
            ))}
            {(overview?.licenses.length ?? 0) === 0 && (
              <p className="account-empty">
                Chưa có giấy phép phát hành cho doanh nghiệp này.
              </p>
            )}
          </div>

          {(overview?.subscriptions ?? []).map((sub, idx) => (
            <div className="account-sub-pill" key={`${sub.locationName}-${idx}`}>
              <strong>{sub.planName}</strong>
              <small>
                {sub.locationName} · {sub.status} · hết hạn{" "}
                {new Intl.DateTimeFormat("vi-VN").format(
                  new Date(sub.currentPeriodEndsAt),
                )}
              </small>
            </div>
          ))}
        </article>

        <article className="player-security-card account-sessions-card">
          <div>
            <span className="player-account-label">
              BẢO MẬT · JWT COOKIE
            </span>
            <h2>Phiên đăng nhập đang hoạt động ({sessions.length})</h2>
          </div>
          <p>
            Xác thực dùng cặp cookie HttpOnly (`melobiz_session` ngắn hạn và{" "}
            `melobiz_refresh` xoay vòng) có lưu IP và thiết bị để thu hồi tức
            thời.
          </p>

          <div className="account-list">
            {sessions.map((session) => (
              <div className="account-list-item" key={session.id}>
                <div>
                  <strong>
                    {summarizeUserAgent(session.userAgent)}{" "}
                    {session.isCurrent && (
                      <span className="account-badge ok">Hiện tại</span>
                    )}
                  </strong>
                  <small>
                    IP: {session.ipAddress || "—"} · Đăng nhập{" "}
                    {formatDate(session.createdAt)}
                  </small>
                </div>
                <button
                  className="account-ghost-btn"
                  disabled={busy}
                  onClick={() =>
                    void handleRevokeSession(session.id, session.isCurrent)
                  }
                  type="button"
                >
                  Thu hồi
                </button>
              </div>
            ))}
          </div>

          <div className="account-security-actions">
            <button
              disabled={loading || busy}
              onClick={() => void onLogout()}
              type="button"
            >
              {loading ? "Đang xử lý..." : "Đăng xuất"}
              <span>→</span>
            </button>
            <button
              className="account-ghost-btn"
              disabled={busy}
              onClick={() => void handleLogoutAll()}
              type="button"
            >
              Đăng xuất tất cả thiết bị
            </button>
          </div>
          {message && <div className="player-account-message">{message}</div>}
        </article>
      </div>
    </section>
  );
}
