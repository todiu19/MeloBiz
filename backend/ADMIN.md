# Quản trị kho nhạc MeloBiz

Đăng nhập rồi mở [trang quản trị](http://localhost:3001/admin). Quyền kho nhạc dùng chung khác với quyền sở hữu doanh nghiệp.

## Cấp quyền

Vào **Phân quyền → Cấp quyền**, điền email, chọn vai trò rồi bấm **Cấp quyền**. Nhân viên dùng Google hoặc OTP với đúng email và hoàn tất đăng ký nếu chưa có tài khoản. Hệ thống không tự gửi thư mời.

| Vai trò | Quyền |
| --- | --- |
| Nghệ sĩ | Gửi bài của mình ở dạng nháp, nghe thử và xem lượt nghe, thời gian nghe, biểu đồ của bài được ghi tên tác giả chính |
| Chỉ xem | Xem kho nhạc, nghe thử và xem thống kê |
| Biên tập viên | Thêm, sửa, xóa bài hát và playlist, khôi phục bài hát |
| Quản trị viên | Mọi quyền biên tập và quản lý quyền nhân viên |

Dùng **Đổi quyền** hoặc **Thu hồi** để thay đổi quyền kho nhạc. Tài khoản MeloBiz vẫn tồn tại. Quản trị chính được đặt trong cấu hình máy chủ và không thể bị thu hồi qua giao diện.

## Tác giả và báo cáo

Địa chỉ đầu tiên trong `CATALOG_ADMIN_EMAILS` được tạo hồ sơ tác giả **Todiu** khi đã đăng ký. Vai trò Nghệ sĩ được cấp theo email trong **Phân quyền**. Hồ sơ nghệ sĩ được liên kết bằng ID tài khoản. Nếu hai người trùng tên thì các bài của họ vẫn được tách biệt.

Nghệ sĩ dùng **Kho nhạc → Thêm bài hát** để gửi bản nháp. Quản trị viên hoặc biên tập viên kiểm tra và công khai bài. Trong trình sửa bài, có thể tìm tác giả rồi chọn từ danh sách hoặc để trống. Thay tác giả chính sẽ chuyển quyền xem báo cáo bài đó sang tác giả mới.

Trong **Thống kê**, chọn một bài hoặc tất cả bài hát và khoảng 7, 30 hoặc 90 ngày. Chọn **Lượt nghe** hoặc **Thời gian nghe** để đổi biểu đồ. Trình phát gửi số giây đã nghe khi đủ điều kiện tính lượt, sau mỗi khoảng 15 giây nghe tiếp và khi tạm dừng hoặc chuyển bài. Các lượt cũ thiếu dữ liệu thời gian không được quy đổi thành toàn bộ độ dài bài. Giao diện sáng hoặc tối được lưu riêng trên trình duyệt.

## Đăng nhạc

1. Vào **Kho nhạc → Thêm bài hát**. Tải tệp MP3, WAV, FLAC, OGG hoặc M4A tối đa 15 MB hoặc nhập URL trực tiếp đến tệp âm thanh bạn có quyền sử dụng.
2. Với tệp tải lên, có thể dùng AI Tagger để gợi ý nhãn. Kiểm tra nhãn, tên bài, nghệ sĩ, chủ sở hữu quyền và phạm vi sử dụng trước khi công khai.
3. Lưu bài hát và kiểm tra phát trong /app. Vào **Playlist** để tạo danh sách, chọn và sắp xếp bài hát.
4. Bài đã xóa được đưa vào **Thùng rác**. Khi khôi phục, kiểm tra lại bản nháp và bật công khai để phát lại.

Trình phát web ghi nhận lượt nghe khi thời gian đã phát đạt 5 giây hoặc nửa thời lượng bài, tùy mốc nào đến trước. Lượt nghe không đại diện cho số người nghe riêng biệt.

## Cài đặt trên máy chủ khác

Với cơ sở dữ liệu hiện hữu, chạy lần lượt các tệp SQL trong database/migrations/006_catalog_staff.sql, 007_catalog_web_plays.sql và 008_personal_music.sql trên PostgreSQL trước khi cập nhật ứng dụng. Cơ sở dữ liệu mới dùng database/schema.sql.

Đặt CATALOG_ADMIN_EMAILS trong backend/.env, phân tách các email bằng dấu phẩy và khởi động lại backend. Lưu bền vững và sao lưu cả backend/uploads/music lẫn PostgreSQL. Nếu chạy nhiều máy chủ, chúng cần dùng chung thư mục nhạc.

## Nhạc và ảnh bìa trên Cloudflare R2

Dùng một bucket R2 riêng tư, cấp quyền đọc và ghi đối tượng giới hạn cho bucket này. Điền bốn biến trong backend/.env rồi khởi động lại backend. Chỉ lưu khóa trong môi trường máy chủ.

```dotenv
R2_ACCOUNT_ID=
R2_BUCKET=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
```

Tại Kho nhạc, chọn tệp nhạc tối đa 15 MB và ảnh JPEG, PNG hoặc WebP tối đa 3 MB. Backend lưu vào music/ và covers/ bằng tên ngẫu nhiên. API đọc tệp qua backend, hỗ trợ tua nhạc. Bài chưa công khai chỉ được đọc qua API quản trị. Đưa bài vào thùng rác vẫn giữ tệp để khôi phục. Thay tệp sẽ xóa bản cũ sau khi lưu thành công.

Khi để trống cả bốn biến, nhạc tải lên vẫn lưu cục bộ và ảnh bìa cần dùng URL. Nếu đã nhập một phần cấu hình R2, hệ thống sẽ báo lỗi khi tải tệp thay vì ghi vào ổ đĩa.

Chạy kiểm thử mô phỏng từ backend bằng `node --import tsx --test tests/r2.test.mjs`.

## Tự chuyển nhạc local sang R2

Sao lưu PostgreSQL và thư mục nhạc trước khi chuyển. Kiểm tra bucket đích và quyền đọc, ghi. Mỗi lần backend khởi động với đủ bốn biến R2, tác vụ nền chạy lần lượt qua các bài có `tracks.storage_key` bắt đầu bằng `local:`, kể cả bản nháp và bài trong thùng rác. Đặt `R2_MIGRATE_LOCAL=false` trong `backend/.env` để tắt tác vụ nhưng vẫn dùng R2 cho tệp mới.

Với Docker, chạy từ thư mục gốc sau khi cập nhật mã và cấu hình.

```sh
docker compose up -d --build --no-deps backend
docker compose logs --tail 100 backend
docker compose exec -T postgres psql -U melobiz -d melobiz -c "SELECT count(*) FROM tracks WHERE storage_key LIKE 'local:%';"
```

- Docker đọc volume `uploads` của backend. Chạy bằng npm sẽ đọc `backend/uploads/music` và database của môi trường npm. Thực hiện trên máy có cả bản ghi và tệp nhạc gốc.
- Backend chỉ tạo đối tượng mới ở `music/`, rồi đọc lại để so sánh từng byte. Nếu đối tượng đã tồn tại, chỉ dùng khi nội dung trùng khớp. Quá trình này phát sinh yêu cầu ghi và đọc R2.
- Sau khi xác minh, PostgreSQL đổi `local:<tên tệp>` thành `r2:<tên tệp>` nếu bài vẫn dùng đúng tệp cũ. ID, playlist và URL phát giữ nguyên. Không cần chạy SQL thay đổi schema.
- Log `R2 migration` đếm số bài đã chuyển (`migrated`), bài đã được sửa trong lúc chuyển (`skipped`) và lỗi (`failed`). Kiểm tra tệp, quyền và kết nối rồi khởi động lại backend để thử các bài còn ở local. Tệp rời ngoài DB, URL bên ngoài và ảnh bìa không thuộc tác vụ này.
- Bản local vẫn còn trên ổ đĩa. Sau khi chuyển, các bài dùng `r2:` cần kết nối R2 để phát. Tắt tác vụ không tự hoàn tác các bản ghi đã chuyển.

## Tệp tải trực tiếp lên Cloudflare R2

Trong bucket riêng tư, đặt nhạc MP3, WAV, OGG, FLAC hoặc M4A vào `music/` và ảnh PNG, JPEG hoặc WebP vào `covers/`. Có thể dùng thư mục con và tên tiếng Việt. Nếu lỡ tạo thêm thư mục trùng tên bucket như `melobiz-media/music/`, hệ thống vẫn nhận diện được. Tên dạng UUID do ứng dụng tạo ngay bên dưới `music/` và `covers/` được dành cho tệp do MeloBiz quản lý.

1. Mở hoặc tải lại trang Admin với quyền quản trị viên hoặc biên tập viên để quét R2 một lần. Trong **Kho nhạc**, nút **Tải lại** và **Đồng bộ từ R2** cũng cập nhật nhạc và danh sách ảnh. Khi để trang mở, lưu chỉnh sửa hoặc dùng tài khoản chỉ xem, ứng dụng không tự quét R2.
2. Bài mới xuất hiện ở **Bản nháp**. Mỗi đường dẫn chỉ nhập một lần, kể cả khi bài đã vào thùng rác. Ví dụ `music/Jazz/Sáng.MP3` được ghép với `covers/Jazz/Sáng.png` khi nhập. Ảnh tải lên sau cũng được ghép nếu bản nháp chưa chỉnh sửa vẫn thiếu ảnh. Nếu khác tên, chọn **Chọn ảnh có sẵn trên R2** trong trình sửa bài.
3. Mở bài để trình duyệt đọc thời lượng. Có thể dùng **Gợi ý bằng AI** cho tệp phù hợp giới hạn 15 MB. Kiểm tra thông tin, nghệ sĩ và quyền sử dụng trước khi bật công khai và lưu.

Đồng bộ chỉ thêm bản nháp, không xoá hoặc sao chép tệp gốc. Giữ nguyên đường dẫn trên R2 để tiếp tục phát nhạc. Nếu di chuyển hoặc xoá tệp trong bucket, cần cập nhật bài tương ứng. Mỗi lượt quét sử dụng quyền liệt kê đối tượng của R2.
