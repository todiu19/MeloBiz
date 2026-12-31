# Quản trị kho nhạc MeloBiz

Đăng nhập rồi mở [trang quản trị](http://localhost:3001/admin). Quyền kho nhạc dùng chung khác với quyền sở hữu doanh nghiệp.

## Cấp quyền

Vào **Nhân viên → Thêm nhân viên**, điền email, chọn vai trò rồi bấm **Cấp quyền**. Nhân viên dùng Google hoặc OTP với đúng email và hoàn tất đăng ký nếu chưa có tài khoản. Hệ thống không tự gửi thư mời.

| Vai trò | Quyền |
| --- | --- |
| Chỉ xem | Xem kho nhạc, nghe thử và xem thống kê |
| Biên tập viên | Thêm, sửa, xóa bài hát và playlist, khôi phục bài hát |
| Quản trị viên | Mọi quyền biên tập và quản lý quyền nhân viên |

Dùng **Đổi quyền** hoặc **Thu hồi** để thay đổi quyền kho nhạc. Tài khoản MeloBiz vẫn tồn tại. Quản trị chính được đặt trong cấu hình máy chủ và không thể bị thu hồi qua giao diện.

## Đăng nhạc

1. Vào **Kho nhạc → Thêm bài hát**. Tải tệp MP3, WAV, FLAC, OGG hoặc M4A tối đa 15 MB hoặc nhập URL trực tiếp đến tệp âm thanh bạn có quyền sử dụng.
2. Với tệp tải lên, có thể dùng AI Tagger để gợi ý nhãn. Kiểm tra nhãn, tên bài, nghệ sĩ, chủ sở hữu quyền và phạm vi sử dụng trước khi công khai.
3. Lưu bài hát và kiểm tra phát trong /app. Vào **Playlist** để tạo danh sách, chọn và sắp xếp bài hát.
4. Bài đã xóa được đưa vào **Thùng rác**. Khi khôi phục, kiểm tra lại bản nháp và bật công khai để phát lại.

Trình phát web ghi nhận lượt nghe khi thời gian đã phát đạt 5 giây hoặc nửa thời lượng bài, tùy mốc nào đến trước. Lượt nghe không đại diện cho số người nghe riêng biệt.

## Cài đặt trên máy chủ khác

Với cơ sở dữ liệu hiện hữu, chạy lần lượt các tệp SQL trong database/migrations/006_catalog_staff.sql và 007_catalog_web_plays.sql trên PostgreSQL trước khi cập nhật ứng dụng. Cơ sở dữ liệu mới dùng database/schema.sql.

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

Khi để trống cả bốn biến, nhạc tải lên vẫn lưu cục bộ và ảnh bìa cần dùng URL. Tệp cũ và liên kết bên ngoài không tự chuyển sang R2. Muốn chuyển một bài cũ hãy dùng chức năng thay tệp. Nếu đã nhập một phần cấu hình R2, hệ thống sẽ báo lỗi khi tải tệp thay vì ghi vào ổ đĩa.

Chạy kiểm thử mô phỏng từ backend bằng `node --import tsx --test tests/r2.test.mjs`.
