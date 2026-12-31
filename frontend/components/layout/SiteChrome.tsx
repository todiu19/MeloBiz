"use client";

import { FormEvent, useEffect, useState } from "react";
import { getCurrentUser } from "@/services/auth";
import { submitContactRequest } from "@/services/public";
import type { CurrentUser } from "@/types/auth";

export function Logo() {
  return (
    <a className="logo" href="/app" aria-label="MeloBiz">
      <span className="logo-mark">
        <i />
        <i />
        <i />
      </span>
      <span>
        Melo<span>Biz</span>
      </span>
    </a>
  );
}

export function SiteHeader() {
  const [user, setUser] = useState<CurrentUser | null>(null);

  useEffect(() => {
    let active = true;

    void getCurrentUser()
      .then((currentUser) => {
        if (active) setUser(currentUser);
      })
      .catch(() => {
        if (active) setUser(null);
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <header>
      <div className="container nav">
        <Logo />
        <nav>
          <a href="/">Tổng quan</a>
          <a href="/loai-hinh">Loại Hình</a>
          <a href="/cach-hoat-dong">Cách hoạt động</a>
          <a href="/bang-gia">Bảng giá</a>
          <a href="/giay-phep">Giấy phép</a>
        </nav>
        <div className={`nav-actions${user ? " authenticated" : ""}`}>
          {user ? (
            <a className="nav-account" href="/tai-khoan">
              <span aria-hidden="true">
                {user.name.trim().charAt(0).toUpperCase()}
              </span>
              Tài khoản
            </a>
          ) : (
            <>
              <a href="/dang-nhap">Đăng nhập</a>
              <a className="button button-small" href="/dang-ky">
                Dùng thử
              </a>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  async function handleSubscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;
    setSending(true);
    setNote("");

    try {
      await submitContactRequest({
        name: "Đăng ký bản tin",
        email: trimmed,
        message: "Đăng ký nhận bản tin mẹo chọn nhạc và cập nhật pháp lý.",
      });
      setEmail("");
      setNote("Đã đăng ký nhận bản tin thành công.");
    } catch (error) {
      setNote((error as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <footer id="lien-he">
      <div className="container footer-grid">
        <div>
          <Logo />
          <p>Nhạc bản quyền cho không gian kinh doanh Việt Nam.</p>
          <div className="socials">
            <a aria-label="Liên hệ" href="/lien-he">
              @
            </a>
            <a aria-label="Giấy phép" href="/giay-phep">
              ✓
            </a>
            <a aria-label="Bảng giá" href="/bang-gia">
              ₫
            </a>
          </div>
        </div>
        <div>
          <h4>Sản phẩm</h4>
          <a href="/loai-hinh">Loại hình</a>
          <a href="/bang-gia">Bảng giá</a>
          <a href="/giay-phep">Tra cứu giấy phép</a>
        </div>
        <div>
          <h4>Công ty</h4>
          <a href="/gioi-thieu">Về chúng tôi</a>
          <a href="/cach-hoat-dong">Cách hoạt động</a>
          <a href="/lien-he">Liên hệ</a>
        </div>
        <div>
          <h4>Nhận bản tin</h4>
          <p>Mẹo chọn nhạc và cập nhật pháp lý mỗi tháng.</p>
          <form onSubmit={handleSubscribe}>
            <input
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Email của bạn"
              required
              type="email"
              value={email}
            />
            <button aria-label="Đăng ký" disabled={sending} type="submit">
              →
            </button>
          </form>
          {note && <small style={{ display: "block", marginTop: 8 }}>{note}</small>}
        </div>
      </div>
      <div className="container footer-bottom">
        <span>© 2026 MeloBiz. Bản thiết kế demo.</span>
        <div>
          <a href="/giay-phep">Điều khoản</a>
          <a href="/lien-he">Bảo mật</a>
        </div>
      </div>
    </footer>
  );
}
