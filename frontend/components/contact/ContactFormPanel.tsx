"use client";

import { FormEvent, useState } from "react";
import { submitContactRequest } from "@/services/public";

export function ContactFormPanel() {
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    businessName: "",
    message: "",
  });
  const [status, setStatus] = useState<
    "idle" | "loading" | "success" | "error"
  >("idle");
  const [feedback, setFeedback] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("loading");
    setFeedback("Đang gửi yêu cầu tư vấn...");

    try {
      const message = await submitContactRequest({
        name: form.name,
        email: form.email,
        phone: form.phone || undefined,
        businessName: form.businessName || undefined,
        message: form.message,
      });
      setStatus("success");
      setFeedback(message);
      setForm({
        name: "",
        email: "",
        phone: "",
        businessName: "",
        message: "",
      });
    } catch (error) {
      setStatus("error");
      setFeedback((error as Error).message);
    }
  }

  return (
    <form className="contact-form-card" onSubmit={handleSubmit}>
      <span className="page-kicker">GỬI YÊU CẦU TƯ VẤN</span>
      <h2>Chia sẻ về không gian của bạn</h2>
      <div className="contact-form-grid">
        <label>
          <span>Họ và tên *</span>
          <input
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Nguyễn Văn A"
            required
            value={form.name}
          />
        </label>
        <label>
          <span>Email *</span>
          <input
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="ban@doanhnghiep.vn"
            required
            type="email"
            value={form.email}
          />
        </label>
        <label>
          <span>Số điện thoại</span>
          <input
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="0901 234 567"
            value={form.phone}
          />
        </label>
        <label>
          <span>Tên doanh nghiệp / chuỗi</span>
          <input
            onChange={(e) => setForm({ ...form, businessName: e.target.value })}
            placeholder="Cà phê Ban Mai"
            value={form.businessName}
          />
        </label>
      </div>
      <label className="contact-form-full">
        <span>Nội dung cần tư vấn *</span>
        <textarea
          onChange={(e) => setForm({ ...form, message: e.target.value })}
          placeholder="Số lượng điểm phát, loại hình kinh doanh, thời gian dự kiến triển khai..."
          required
          rows={5}
          value={form.message}
        />
      </label>
      <button className="button" disabled={status === "loading"} type="submit">
        {status === "loading" ? "Đang gửi..." : "Gửi yêu cầu"}
        <span>→</span>
      </button>
      {feedback && (
        <div className={`contact-feedback ${status}`}>{feedback}</div>
      )}
    </form>
  );
}
