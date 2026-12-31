import type { Metadata } from "next";
import { ContactFormPanel } from "@/components/contact/ContactFormPanel";
import { SiteFooter, SiteHeader } from "@/components/layout/SiteChrome";

export const metadata: Metadata = {
  title: "Liên hệ & tư vấn | MeloBiz",
  description:
    "Liên hệ đội ngũ MeloBiz để nhận tư vấn chọn nhạc bản quyền và báo giá cho chuỗi cửa hàng.",
};

export default function ContactPage() {
  return (
    <main className="content-page">
      <SiteHeader />

      <section className="content-page-hero">
        <div className="container content-page-hero-grid">
          <div>
            <span className="page-kicker">LIÊN HỆ MELOBIZ</span>
            <h1>
              Cần nhạc hợp gu?
              <br />
              <em>Để chúng tôi tư vấn.</em>
            </h1>
          </div>
          <div>
            <p>
              Từ quán độc lập đến chuỗi nhiều chi nhánh, đội ngũ MeloBiz sẽ đề
              xuất mood nhạc, lịch phát và gói cấp phép phù hợp nhất.
            </p>
            <div className="pricing-reassurance">
              <span>✓ Phản hồi trong ngày</span>
              <span>✓ Tư vấn theo loại hình</span>
              <span>✓ Hỗ trợ báo giá chuỗi</span>
            </div>
          </div>
        </div>
      </section>

      <section className="contact-section">
        <div className="container contact-layout">
          <ContactFormPanel />
          <aside className="contact-aside">
            <span className="page-kicker">KÊNH TRỰC TIẾP</span>
            <h3>Kết nối nhanh</h3>
            <dl>
              <div>
                <dt>Email tư vấn</dt>
                <dd>
                  <a href="mailto:hello@melobiz.vn">hello@melobiz.vn</a>
                </dd>
              </div>
              <div>
                <dt>Thời gian hỗ trợ</dt>
                <dd>Thứ 2 – Thứ 6 · 08:30 – 18:00</dd>
              </div>
              <div>
                <dt>Địa chỉ</dt>
                <dd>TP. Hồ Chí Minh, Việt Nam</dd>
              </div>
            </dl>
          </aside>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
