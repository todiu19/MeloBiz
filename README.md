# MeloBiz

MeloBiz giúp doanh nghiệp quản lý nhạc nền, tạo playlist và lập lịch phát theo khung giờ. Nhân viên có thể quản lý kho nhạc, phân quyền và xem thống kê trên trang quản trị. AI Tagger gợi ý nhãn cho bài hát, còn chatbot tra cứu chính sách từ kho tri thức Neo4j.

[Chạy lần đầu](#cai-dat) · [Cấu hình](#cau-hinh) · [Kiểm tra](#kiem-tra) · [Phát triển bằng npm](#npm) · [Triển khai HTTPS và sao lưu](deploy/README.md)

## Chạy hằng ngày bằng Docker

Nếu máy đã cấu hình MeloBiz, mở Docker Desktop hoặc khởi động Docker Engine rồi chạy từ thư mục chứa `docker-compose.yml`.

```sh
docker compose up -d
docker compose ps -a
```

| Địa chỉ mặc định | Chức năng |
| --- | --- |
| [localhost:8080](http://localhost:8080) | Trang chủ |
| [localhost:8080/app](http://localhost:8080/app) | Trình phát và lịch phát |
| [localhost:8080/admin](http://localhost:8080/admin) | Kho nhạc, playlist, nhân viên và thống kê |
| [localhost:8080/health](http://localhost:8080/health) | Tình trạng API |
| [localhost:8080/api/v1/ai/status](http://localhost:8080/api/v1/ai/status) | Kết nối Neo4j, số tài liệu, vector và trạng thái Tagger |

Dùng `docker compose stop` để dừng. Tránh `docker compose down -v` vì lệnh này xoá các volume chứa dữ liệu.

<a id="cai-dat"></a>

## Cài lần đầu từ Git

Chuẩn bị Git, Docker có Compose v2 và Node.js 22 để chạy các script khởi tạo và kiểm tra. Các lệnh bên dưới dùng shell macOS hoặc Linux.

### 1. Tạo cấu hình

```sh
git clone https://github.com/todiu19/MeloBiz.git
cd MeloBiz
node deploy/init.mjs
cp -n backend/.env.example backend/.env
chmod 600 backend/.env
mkdir -p ai-tagger/models
```

Nếu đã clone, bắt đầu từ `node deploy/init.mjs` trong thư mục dự án. Script tạo mật khẩu PostgreSQL, Neo4j và hai khoá JWT ngẫu nhiên. Cả script và `cp -n` đều giữ nguyên file đã có.

### 2. Chuẩn bị AI Tagger và các tích hợp

**Git không chứa trọng số AI Tagger.** Chép tệp từ bản triển khai MeloBiz đang hoạt động vào `ai-tagger/models/melobiz_tagger.pt` hoặc [huấn luyện từ dữ liệu FMA](ai-tagger/README.md). File `.metrics.json` chỉ chứa kết quả đánh giá. Thiếu tệp `.pt` sẽ khiến kiểm tra sức khoẻ của Tagger thất bại.

Điền các dịch vụ cần dùng trong `backend/.env` theo [bảng cấu hình](#cau-hinh). Có thể chạy thử giao diện khi chưa có khoá Gemini. Để vào trang quản trị, cấu hình ít nhất một cách đăng nhập và email quản trị.

### 3. Khởi động và xác minh

```sh
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps -a
```

Caddy là dịch vụ duy nhất mở cổng ra máy chủ. Bảy dịch vụ chạy thường xuyên gồm `gateway`, `frontend`, `backend`, `postgres`, `redis`, `neo4j` và `tagger`. Hai tác vụ sau hiển thị **Exited (0)** khi hoàn thành thành công.

- `db-init` tạo schema PostgreSQL nếu cần và áp dụng các migration 006, 007, 008. Compose tắt dữ liệu demo.
- `sync-kg` đồng bộ kho tri thức vào Neo4j, database `melobiz`. Trang web có thể mở được trước khi đồng bộ xong.

Đợi các dịch vụ sẵn sàng rồi chạy `node deploy/check.mjs`. Xem [cách đọc kết quả](#kiem-tra) nếu có lỗi.

<a id="cau-hinh"></a>

## Cấu hình môi trường

| File | Phạm vi | Nội dung |
| --- | --- | --- |
| `.env` ở gốc | Docker Compose | Mật khẩu PostgreSQL và Neo4j, khoá JWT, URL công khai, cổng và cookie |
| [`backend/.env`](backend/.env.example) | Docker và npm | Google OAuth, SMTP, email quản trị, Gemini, Cloudflare R2 |
| [`backend/.env.local`](backend/.env.local.example) | Backend chạy bằng npm | Kết nối dịch vụ trên máy, JWT, CORS và callback Google |
| [`frontend/.env.local`](frontend/.env.example) | Frontend chạy bằng npm | `API_URL` và `NEXT_PUBLIC_API_URL` |

Compose dùng thông tin từ `.env` gốc để khởi tạo database và cấp kết nối cho backend qua mạng nội bộ. **Sửa mật khẩu trong file không tự đổi mật khẩu của database đã có dữ liệu.** Giữ bản sao bí mật ở nơi riêng tư và chỉ đưa file mẫu lên Git.

### Đăng nhập và quản trị

Trong `backend/.env`, bỏ dấu `#` ở đầu các dòng cần dùng và thay giá trị mẫu.

- **Google OAuth** dùng `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET`. Đăng ký callback mặc định của Docker là `http://localhost:8080/api/v1/auth/google/callback`.
- **OTP qua email** dùng `SMTP_URL` và `SMTP_FROM`. Redis lưu OTP tạm thời.
- **Quản trị kho nhạc** dùng `CATALOG_ADMIN_EMAILS`, phân tách nhiều email bằng dấu phẩy. Đăng nhập bằng email đã xác minh rồi vào **Phân quyền → Cấp quyền** để cấp quyền.

### Danh sách phát cá nhân

Đăng nhập rồi mở [Danh sách phát](http://localhost:8080/app?view=playlists). Chọn **Tạo danh sách**, đặt tên và đánh dấu nhiều bài hát. Nút **＋** bên cạnh bài hát cho phép chọn danh sách đích. Mở từng danh sách để phát, đổi tên, thêm, bỏ, sắp xếp bài hoặc xóa danh sách. Chỉ tài khoản tạo danh sách mới truy cập được qua ứng dụng. Danh sách do MeloBiz biên tập được quản lý riêng.

### Nhạc và ảnh bìa

Để lưu trên Cloudflare R2, cấu hình đủ `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` và `R2_SECRET_ACCESS_KEY` cho bucket riêng tư. Khi cả bốn biến để trống, nhạc tải lên nằm trong volume `uploads` và ảnh bìa dùng URL. Khi khởi động với đủ cấu hình R2, backend [tự chuyển nhạc local đã đăng ký trong kho](backend/ADMIN.md) và giữ bản gốc. Đặt `R2_MIGRATE_LOCAL=false` trước khi khởi động để tắt bước này.

Khi quản trị viên hoặc biên tập viên mở hay tải lại trang Admin, MeloBiz quét R2 để nhập nhạc mới dưới dạng bản nháp. Nút **Tải lại** trong **Kho nhạc** và **Đồng bộ từ R2** cũng quét một lần. Không có lịch quét nền.

Vào **Kho nhạc → Thêm bài hát**, tải nhạc có quyền sử dụng, kiểm tra nhãn gợi ý và thông tin bản quyền rồi công khai. Xem [hướng dẫn quản trị](backend/ADMIN.md) để tạo playlist, phân quyền và khôi phục bài đã xoá.

### Gemini và kho tri thức

Đặt `GEMINI_API_KEY` trong `backend/.env`. Model mặc định cho chat và gợi ý lịch phát là `gemini-3.6-flash`. Khi có key, `sync-kg` gửi tiêu đề và nội dung tài liệu tới Google để tạo vector 768 chiều bằng `gemini-embedding-2`. Kiểm tra nội dung trước khi đồng bộ. Các lệnh gọi Gemini có thể phát sinh phí.

Khi thiếu key, chatbot tìm theo từ khoá và trích nội dung tài liệu, còn lịch phát dùng quy tắc. AI Tagger chạy riêng bằng PyTorch.

## Cập nhật hệ thống

| Thay đổi | Lệnh chạy từ thư mục gốc |
| --- | --- |
| Sửa `backend/.env` | `docker compose up -d --no-deps --force-recreate backend` |
| Thêm key Gemini lần đầu hoặc cập nhật [tài liệu KG-RAG](backend/knowledge/README.md) | Khi PostgreSQL và Neo4j đã sẵn sàng, chạy `docker compose run --rm --no-deps sync-kg` |
| Sửa mã nguồn ứng dụng | `docker compose up -d --build` |
| Thay trọng số Tagger | `docker compose restart tagger` |
| Xem lỗi khởi động | `docker compose logs --tail 50 backend tagger db-init sync-kg` |

<a id="kiem-tra"></a>

## Kiểm tra hệ thống

```sh
node deploy/check.mjs
```

Script đọc `PUBLIC_URL` từ `.env` gốc, kiểm tra giao diện, API, kết nối Neo4j, kho tài liệu và trạng thái model Tagger. **`401 /api/v1/admin` là kết quả mong đợi** khi chưa đăng nhập.

- So sánh `vectorDocumentCount` với `documentCount` để biết có bao nhiêu mục đã có vector. Nếu chỉ dùng tìm kiếm từ khoá, số vector có thể bằng 0.
- `geminiConfigured: true` cho biết backend đã nhận key. Chạy `node deploy/check.mjs --ai` để thử chatbot và gợi ý lịch phát thực tế. Khi thiếu key, script kiểm tra chế độ dự phòng.

<a id="npm"></a>

## Phát triển bằng npm

Dự án dùng npm workspaces cho [frontend](frontend/) (React, Next.js và vinext) và [backend](backend/README.md) (Express 5 và TypeScript). Docker đã chạy cả hai ứng dụng nên chỉ dùng quy trình này khi cần chạy mã nguồn trực tiếp.

```sh
npm ci
cp -n backend/.env.example backend/.env
cp -n backend/.env.local.example backend/.env.local
cp -n frontend/.env.example frontend/.env.local
```

Làm theo [hướng dẫn PostgreSQL và cấu hình backend](backend/README.md), thay các giá trị mẫu trong `backend/.env.local` và chuẩn bị Redis. Để dùng đầy đủ AI, chạy thêm Neo4j và [AI Tagger](ai-tagger/README.md). Compose mặc định không công bố cổng của các dịch vụ này. Dữ liệu PostgreSQL trên máy và trong Docker độc lập.

```sh
npm run dev
```

Mở [frontend](http://localhost:3001) hoặc [API health](http://localhost:4000/health). Khi chạy riêng, dùng `npm run dev:frontend` hoặc `npm run dev:backend`.

| Tác vụ | Lệnh |
| --- | --- |
| Kiểm tra TypeScript backend | `npm run typecheck --workspace @melobiz/backend` |
| Chạy kiểm thử backend | `(cd backend && node --import tsx --test tests/*.test.mjs)` |
| Đồng bộ Neo4j local | `npm run sync:kg --workspace @melobiz/backend` |
| Build frontend, backend và gói Sites | `npm run build` |
| Đóng gói triển khai Docker | `sh deploy/package.sh` |

`npm run build` tạo lại thư mục `dist/` ở gốc. Nếu cần cả hai bản build, chạy lệnh đóng gói Docker sau cùng để giữ `dist/melobiz-deploy.tar.gz`. Xem [hướng dẫn triển khai](deploy/README.md) để cấu hình HTTPS, chuyển dữ liệu và sao lưu.
