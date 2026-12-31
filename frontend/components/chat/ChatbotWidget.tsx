"use client";

import "@/styles/chatbot.css";
import { FormEvent, useEffect, useRef, useState } from "react";
import { apiUrl } from "@/services/auth";

interface ChatSource {
  id: string;
  title: string;
  category: string;
  url: string | null;
  score: number;
  topics: string[];
  relatedTitles: string[];
}

interface ChatLicense {
  code: string;
  businessName: string;
  locationName: string;
  scope: string;
  status: "active" | "expired" | "revoked";
  validFrom: string;
  validUntil: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: ChatSource[];
  license?: ChatLicense | null;
  mode?: string;
}

interface ChatbotStatus {
  neo4jConnected: boolean;
  chatModel: string | null;
  documentCount: number;
}

const quickPrompts = [
  "Giá gói MeloBiz là bao nhiêu?",
  "Gợi ý nhạc cho quán cà phê",
  "Kiểm tra giấy phép MELO-2026-001",
  "Đăng nhập JWT cookie hoạt động ra sao?",
];

export function ChatbotWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<ChatbotStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "Chào bạn! Mình là trợ lý MeloBiz. Bạn muốn hỏi về bảng giá, loại hình kinh doanh hay tra cứu mã giấy phép?",
    },
  ]);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || status) return;
    void fetch(`${apiUrl}/ai/status`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (payload?.success && payload.data) {
          setStatus(payload.data as ChatbotStatus);
        }
      })
      .catch(() => {});
  }, [open, status]);

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [messages, loading, open]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const history = messages.slice(-6).map((item) => ({
      role: item.role,
      content: item.content,
    }));

    setMessages((prev) => [...prev, { role: "user", content: trimmed }]);
    setInput("");
    setLoading(true);

    try {
      const response = await fetch(`${apiUrl}/ai/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed, history }),
      });
      const payload = (await response.json()) as {
        success?: boolean;
        message?: string;
        data?: {
          reply: string;
          mode: string;
          sources: ChatSource[];
          license: ChatLicense | null;
        };
      };

      if (!response.ok || !payload.success || !payload.data) {
        throw new Error(
          payload.message ?? "Không thể phản hồi lúc này. Vui lòng thử lại.",
        );
      }

      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: payload.data!.reply,
          sources: payload.data!.sources,
          license: payload.data!.license,
          mode: payload.data!.mode,
        },
      ]);
    } catch (error) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `Lỗi kết nối: ${(error as Error).message}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(input);
  }

  return (
    <div className="mb-chat-root">
      {open && (
        <section className="mb-chat-panel" aria-label="Trợ lý tư vấn MeloBiz">
          <header className="mb-chat-header">
            <div>
              <strong>Trợ lý MeloBiz AI</strong>
              <small>
                <i
                  className={
                    status?.neo4jConnected && status.documentCount > 0
                      ? "online"
                      : ""
                  }
                />
                {status?.chatModel ?? "Tra cứu tài liệu"}
                {status?.neo4jConnected && ` · ${status.documentCount} tài liệu`}
              </small>
            </div>
            <button
              aria-label="Đóng khung chat"
              onClick={() => setOpen(false)}
              type="button"
            >
              ×
            </button>
          </header>

          <div className="mb-chat-body" ref={bodyRef}>
            {messages.map((msg, index) => (
              <div className={`mb-chat-msg ${msg.role}`} key={index}>
                <div className="mb-chat-bubble">
                  <p>{msg.content}</p>
                  {msg.mode === "gemini" && <small>Trả lời bằng Gemini</small>}
                  {msg.mode === "graph-extractive" && <small>Tra cứu trực tiếp</small>}
                  {msg.license && (
                    <div className="mb-chat-license">
                      <b>{msg.license.code}</b>
                      <span>{msg.license.businessName}</span>
                      <small>
                        {msg.license.locationName} · {msg.license.status} (
                        {msg.license.validFrom} → {msg.license.validUntil})
                      </small>
                    </div>
                  )}
                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mb-chat-sources">
                      <span>Nguồn Neo4j:</span>
                      {msg.sources.slice(0, 3).map((src) =>
                        src.url ? (
                          <a href={src.url} key={src.id}>
                            {src.title}
                          </a>
                        ) : (
                          <em key={src.id}>
                            {src.title}
                          </em>
                        ),
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <div className="mb-chat-msg assistant">
                <div className="mb-chat-bubble typing">
                  Đang tổng hợp câu trả lời...
                </div>
              </div>
            )}
          </div>

          {messages.length <= 2 && (
            <div className="mb-chat-quick">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => void sendMessage(prompt)}
                  type="button"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          <form className="mb-chat-form" onSubmit={handleSubmit}>
            <input
              onChange={(event) => setInput(event.target.value)}
              placeholder="Hỏi giá, loại hình hoặc mã MELO-2026-001..."
              value={input}
            />
            <button disabled={loading || !input.trim()} type="submit">
              →
            </button>
          </form>
        </section>
      )}

      <button
        aria-label="Mở trợ lý tư vấn MeloBiz AI"
        className="mb-chat-fab"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <span>♪</span>
        {open ? "Đóng" : "Tư vấn AI"}
      </button>
    </div>
  );
}
