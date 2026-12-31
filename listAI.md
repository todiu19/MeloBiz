# Kế hoạch tích hợp AI cho MeloBiz

Tài liệu tổng hợp các hướng tích hợp AI phù hợp với kiến trúc hiện tại của **MeloBiz Platform** (Express 5 + PostgreSQL + Redis + Next.js/vinext).

---

## 1. Nhóm ưu tiên làm trước (MVP — gọn, chi phí thấp, giá trị cao)

### 1.1. AI tạo playlist & lịch phát theo mô tả tự nhiên
- **Bài toán:** Chủ quán chỉ cần mô tả không gian bằng tiếng Việt tự nhiên, ví dụ: *"Quán cà phê specialty 30m², sáng khách làm laptop, chiều đông bạn trẻ, tối nhẹ nhàng."*
- **Cách hoạt động:** Backend lấy danh sách bài hát thật từ bảng `tracks`, gửi cho AI chọn và trả về **JSON lịch phát theo khung giờ** khớp đúng ID bài hát có trong DB.
- **Vị trí gắn:** Trang `/app` (trình phát nhạc) + endpoint `POST /api/v1/ai/schedule-suggest`.

### 1.2. Chatbot tư vấn gói dịch vụ, loại hình & tra cứu giấy phép
- **Bài toán:** Giải đáp nhanh câu hỏi về giá (`plans`), 18 loại hình kinh doanh (`industries`), FAQ pháp lý và tra cứu giấy phép trực tiếp trong khung chat.
- **Cách hoạt động:** Kết hợp ngữ cảnh dữ liệu từ PostgreSQL và **Function Calling** gọi lại logic `findLicense` (`POST /api/v1/licenses/lookup`) để kiểm tra mã giấy phép (ví dụ `MELO-2026-001`).
- **Vị trí gắn:** Widget chat góc dưới website + endpoint `POST /api/v1/ai/chat`.

### 1.3. AI tự động gắn nhãn metadata cho bài hát mới
- **Bài toán:** Giảm công nhập liệu khi admin thêm bài hát vào kho nhạc.
- **Cách hoạt động:** Tự đề xuất `mood`, `energy` (1–5), `genre`, mô tả ngắn phù hợp không gian quán cho bảng `tracks`.
- **Vị trí gắn:** Công cụ quản trị nội bộ (Admin) + endpoint `POST /api/v1/ai/tag-track`.

---

## 2. Nhóm nâng cao (khi có kho nhạc thật & nhiều khách hàng)

### 2.1. Tìm kiếm nhạc theo ngữ nghĩa / cảm xúc (Semantic Search / RAG)
- **Công nghệ:** Extension `pgvector` ngay trong PostgreSQL + embeddings (ví dụ `gemini-embedding-001` / `gemini-embedding-2`).
- **Ví dụ:** Khách gõ *"nhạc chiều mưa ấm áp ngồi đọc sách"* vẫn tìm ra bài phù hợp dù không trùng từ khóa tên bài hát.

### 2.2. Phân tích lịch sử phát (`play_history`) cho chủ chuỗi
- Tổng hợp báo cáo theo tuần/tháng: bài nào phát nhiều, khung giờ nào thường bị bỏ qua bài, đề xuất đổi mood hoặc playlist tối ưu cho từng chi nhánh.

### 2.3. Tạo nhạc nền độc quyền bằng AI
- Hướng mở rộng kho nhạc nền riêng, giảm phụ thuộc bản quyền bên thứ ba.
- **Lưu ý quan trọng:** Phải kiểm tra kỹ điều khoản sử dụng thương mại (*commercial rights*) của nhà cung cấp model trước khi cấp giấy chứng nhận phát công khai cho khách hàng.

---

## 3. Kiến trúc tích hợp đề xuất

```mermaid
flowchart LR
  FE["Frontend\n(/app, trang chủ)"] -->|"JWT cookie / request"| BE["Backend Express\n/api/v1/ai/..."]
  BE -->|"1. Rate limit"| R["Redis\n(đã có sẵn)"]
  BE -->|"2. Lấy dữ liệu thật\n(tracks, industries, license)"| DB["PostgreSQL"]
  BE -->|"3. Gọi LLM API\n(Structured Output / Tools)"| AI["Gemini API\n(@google/genai)"]
  AI -->|"JSON có cấu trúc"| BE
  BE -->|"Kiểm tra lại ID thật"| FE
```

---

## 4. Công nghệ & lưu ý bảo mật

- **SDK gợi ý:** `@google/genai` (Gemini API — hỗ trợ tiếng Việt tốt, structured output, function calling và embeddings).
- **Giấu API key ở backend:** Đặt `GEMINI_API_KEY` trong `backend/.env`, tuyệt đối không đặt biến `NEXT_PUBLIC_`.
- **Chống spam & tốn chi phí token:** Bắt buộc gắn `createRateLimiter` (Redis sẵn có) và ưu tiên yêu cầu đăng nhập `requireAuth` (JWT cookie) cho các tính năng nặng.
- **Chống AI "bịa" dữ liệu:** Ép trả JSON theo schema cố định (Structured Output) và luôn đối chiếu lại `trackId`, mã giấy phép, giá gói với dữ liệu thật trong PostgreSQL trước khi trả về frontend.
- **Bản quyền & pháp lý:** Ghi rõ nguồn gốc bài hát (`rights_owner`, `license_scope`) nếu dùng nhạc sinh bằng AI.

---

## 5. Checklist triển khai

- [x] Tích hợp Chatbot GraphRAG dùng **Neo4j Vector Index (768 chiều, cosine)** + **Gemini Embedding 2 và tìm kiếm từ khóa** + widget chat trên frontend
- [x] Tích hợp **AI lên playlist & lịch phát** dùng **Gemini API** + endpoint `POST /api/v1/ai/schedule-suggest` + cache Redis + tab **AI Lên lịch** trong `/app`
- [x] Tạo microservice **PyTorch Audio Auto-Tagger** (`ai-tagger/` — CNN multi-task + `librosa` + FastAPI) + nối `POST /api/v1/ai/tag-track` bên Express
- [x] Tạo kho tài liệu chính sách **`backend/knowledge/{txt,pdf,web}`** tự đọc & cắt chunk khi chạy `npm run sync:kg`
- [ ] Cài Python env trong `ai-tagger/`, train file `models/melobiz_tagger.pt` (trên máy hoặc Google Colab) và chạy `uvicorn app:app --port 8000`
- [ ] Chạy `docker compose up -d` để bật PostgreSQL, Redis và Neo4j
- [ ] Chạy `docker compose run --rm --no-deps sync-kg` sau khi cấu hình Gemini
- [ ] Thêm `NEO4J_HTTP_URL`, `NEO4J_USER`, `NEO4J_PASSWORD`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_TAGGER_URL` vào `backend/.env`
- [ ] Chạy `npm run sync:kg --workspace @melobiz/backend` để nạp dữ liệu vào Neo4j
