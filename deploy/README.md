# Triển khai MeloBiz bằng Docker Compose

Chạy lệnh từ thư mục chứa docker-compose.yml. Dùng Docker Engine hoặc Docker Desktop có Compose v2 trở lên. Các script .mjs dùng Node.js 22. Có thể chạy các script init và check bằng image Node nếu máy chủ chưa cài Node.

## Vị trí cấu hình

- `.env` ở gốc chứa mật khẩu PostgreSQL, Neo4j, khóa JWT và địa chỉ công khai của Docker.
- `docker-compose.yml` cấp các địa chỉ nội bộ postgres, redis, neo4j và tagger cho backend. Địa chỉ trình duyệt và Google callback được tạo từ PUBLIC_URL.
- `backend/.env` chứa cấu hình Google, SMTP, email quản trị, Gemini, R2 và thời hạn phiên. Không lặp lại mật khẩu database hoặc khóa JWT ở đây.
- `backend/.env.local` chỉ dành cho npm trên máy phát triển. Compose không đọc file này. Khi tạo máy mới có thể sao chép từ backend/.env.local.example để chạy ngoài Docker.

Với volume có dữ liệu, sửa mật khẩu trong file không đổi mật khẩu đã lưu trong database. Cần giữ thông tin đăng nhập khớp. Không ghi mật khẩu trực tiếp vào docker-compose.yml.

## Trên máy phát triển đã cấu hình

```sh
docker compose up -d --build
docker compose ps -a
node deploy/check.mjs --ai
```

Mở http://localhost:8080 và http://localhost:8080/admin. Chỉ Caddy công bố cổng. API, frontend, PostgreSQL 17, Redis, Neo4j melobiz và AI Tagger dùng mạng riêng của Compose. Hai tác vụ db-init và sync-kg kết thúc với mã 0 khi hoàn tất. Web có thể khởi động trước khi AI sẵn sàng. Khi cập nhật tài liệu, chạy lại `docker compose run --rm --no-deps sync-kg` sau khi các dịch vụ đã sẵn sàng.


## Gemini API

Tạo khóa trong [Google AI Studio](https://aistudio.google.com/apikey), điền GEMINI_API_KEY trong backend/.env và giữ GEMINI_MODEL=gemini-3.6-flash hoặc chọn model hỗ trợ generateContent và JSON có cấu trúc. Sau khi đổi khóa, chạy `docker compose up -d --no-deps --force-recreate backend`, `docker compose run --rm --no-deps sync-kg` rồi `node deploy/check.mjs --ai`. Khi có khóa, đồng bộ gửi tiêu đề và nội dung tài liệu đã chọn tới gemini-embedding-2 để tạo vector 768 chiều. Đồng bộ và kiểm tra AI có thể phát sinh phí. Xem lại dữ liệu trước khi cấp khóa. Không đặt khóa trong frontend.

Chatbot gửi câu hỏi, lịch sử gần đây và các đoạn tài liệu liên quan đến Google. Tra cứu trực tiếp mã giấy phép và mã số thuế được xử lý nội bộ. Lịch phát gửi mô tả, khung giờ và thông tin bài hát, không gửi tệp âm thanh. Khi thiếu khóa hoặc Gemini lỗi, hệ thống trích tài liệu và tạo lịch theo quy tắc.

Neo4j lập chỉ mục toàn văn khi chạy sync-kg, kể cả nếu chưa có khóa. Khi không có vector Gemini hoặc API lỗi, chatbot tìm từ khóa có hoặc không dấu. API /api/v1/ai/status cho biết số mục đã có vector trong vectorDocumentCount. Vector cũ được giữ riêng và không dùng cho truy vấn Gemini.

## Máy chủ mới

1. Chuẩn bị VPS Linux. Với AI Tagger trên CPU, có thể bắt đầu thử nghiệm với 4–8 vCPU, RAM 16 GB và ít nhất 50 GB ổ đĩa trống. Đây là ước lượng khởi điểm. Đo thời gian trả lời khi nhiều người dùng đồng thời trước khi chọn cấu hình chính thức.
2. Trỏ DNS của tên miền về VPS, cho phép TCP 80 và 443 và giữ lối SSH của bạn. Nếu dùng Cloudflare DNS, kiểm tra HTTPS trực tiếp trước khi bật proxy. Dùng Full (strict) khi bật proxy.
3. Tại máy phát triển chạy `sh deploy/package.sh`. Chuyển riêng gói dist/melobiz-deploy.tar.gz qua SSH và giải nén vào thư mục mới. Gói có trọng số ai-tagger/models/melobiz_tagger.pt vốn bị Git bỏ qua. Gói không chứa dữ liệu khách hàng từ PostgreSQL, tệp nhạc đã tải hoặc bí mật trong .env. Rà soát backend/knowledge trước khi phân phối vì có thể có tài liệu nội bộ.
4. Trên máy mới, thay music.example.com bằng domain của bạn trong lệnh sau.

```sh
node deploy/init.mjs music.example.com
cp -n backend/.env.example backend/.env
chmod 600 backend/.env
```

Nếu chỉ có Docker, thay lệnh Node ở trên bằng `docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:/work" -w /work node:22-bookworm-slim node deploy/init.mjs music.example.com`. Để thử ở localhost, bỏ tham số domain. Script giữ nguyên .env nếu đã tồn tại. Nếu chuyển cùng máy từ local sang public, giữ mật khẩu và khóa, đặt SITE_ADDRESS bằng domain, PUBLIC_URL bằng https:// kèm domain, BIND_IP=0.0.0.0, HTTP_PORT=80, HTTPS_PORT=443 và SECURE_COOKIES=true.

5. Sửa backend/.env và bỏ dấu # ở đầu các dòng sử dụng.

| Biến | Thiết lập |
| --- | --- |
| CATALOG_ADMIN_EMAILS | Email quản trị chính, phân tách bằng dấu phẩy |
| SMTP_URL, SMTP_FROM | Máy chủ gửi OTP và địa chỉ gửi được xác thực |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | OAuth client của ứng dụng |
| R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY | Khóa truy cập bucket R2 riêng tư, giới hạn quyền đọc và ghi trong bucket |

Đăng ký redirect URI `https://music.example.com/api/v1/auth/google/callback` với Google. Khi thử local dùng `http://localhost:8080/api/v1/auth/google/callback`. Kiểm tra ít nhất một cách đăng nhập trước khi mở cho khách. Khi cấu hình đủ R2, backend tự sao chép và xác minh nhạc local có trong database lúc khởi động. Nếu muốn hoãn chuyển, đặt `R2_MIGRATE_LOCAL=false` trong `backend/.env`. Nếu chưa cấu hình R2, tệp nhạc mới lưu vào volume uploads, ảnh bìa dùng URL. Không sao chép .env local lên VPS. Compose lấy mật khẩu DB và khóa JWT từ .env ở gốc. Lưu bản sao các khóa ở nơi riêng tư.

6. Nếu muốn chuyển dữ liệu thật, khôi phục bản sao PostgreSQL theo mục dưới trước lần chạy toàn bộ đầu tiên. Nếu bỏ qua, ứng dụng tạo database mới từ schema SQL và tắt seed demo.

```sh
docker compose config --quiet
docker compose build
docker compose up -d
docker compose logs --tail 30 sync-kg
docker compose ps -a
node deploy/check.mjs --ai
```

Nếu VPS chỉ có Docker, dùng `docker run --rm -v "$PWD:/work:ro" -w /work node:22-bookworm-slim node deploy/check.mjs --ai` khi tên miền HTTPS đã hoạt động. Kiểm tra đăng nhập, thêm nhạc, tải ảnh, phát thử, quyền nhân viên và khôi phục thùng rác trước khi chuyển khách sang hệ thống mới.

## Chuyển và sao lưu dữ liệu

Máy phát triển dùng database Docker độc lập. Dữ liệu hai bên không tự đồng bộ. Chỉ dùng một hệ thống để ghi sau khi chuyển. Khi chuyển từ PostgreSQL macOS sang volume mới, chạy `docker compose up -d --wait postgres` rồi `node deploy/import-local.mjs` trước khi chạy db-init. Script cần pg_dump, đọc DATABASE_URL của backend/.env.local, bỏ qua auth_sessions và dừng nếu database đích đã có bảng.

Tạo bản sao từ Docker khi không còn thao tác ghi. Lưu tệp riêng, truyền bằng kênh bảo mật và kiểm tra khôi phục.

```sh
umask 077
docker compose exec -T postgres pg_dump -U melobiz -d melobiz -Fc --exclude-table-data=public.auth_sessions > melobiz.dump
```

Chỉ chạy lệnh sau trên VPS mới có database trống. Lệnh cuối khởi động ứng dụng sau khi nhập.

```sh
docker compose up -d --wait postgres
docker compose exec -T postgres pg_restore -U melobiz -d melobiz --single-transaction --no-owner --no-privileges < melobiz.dump
docker compose up -d --build
```

Sao lưu thêm backend/knowledge, trọng số Tagger, tệp trong volume uploads nếu có, dữ liệu R2 và các volume quan trọng. Neo4j được dựng lại từ tài liệu và PostgreSQL. Thay đổi thủ công trên đồ thị cần sao lưu riêng. Redis mới không giữ OTP cũ. Các migration 006, 007 và 008 chạy được nhiều lần trên schema hiện hành. Trước khi cập nhật, kiểm tra migration mới. Dừng bằng `docker compose stop`. Tránh `docker compose down -v` vì lệnh này xóa volume.

## Chẩn đoán

- Nếu AI Tagger báo unhealthy, kiểm tra tệp ai-tagger/models/melobiz_tagger.pt có tồn tại và đọc được bởi UID 10001. Khi triển khai trực tiếp từ Git, chép trọng số riêng trước khi chạy Compose.
- Kiểm tra `docker compose ps -a`, `docker compose logs --tail 40 backend tagger` và `docker compose logs --tail 30 sync-kg`. Đừng công khai log chứa thông tin đăng nhập.
- Nếu đã chạy với npm và chuyển sang Docker, truy cập URL cổng 8080. Cổng 3001 của môi trường npm vẫn có thể trỏ tới PostgreSQL cũ. Không trộn các thao tác ghi giữa hai bản.
