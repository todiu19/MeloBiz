# Kho tài liệu chính sách MeloBiz (`backend/knowledge/`)

Chỉ cần thả tài liệu vào đúng thư mục bên dưới rồi chạy lệnh đồng bộ vào **Neo4j (tìm từ khóa và vector Gemini 768 chiều)**:

```bash
npm run sync:kg --workspace @melobiz/backend
```

Khi dùng Docker, chạy `docker compose run --rm --no-deps sync-kg` sau khi Neo4j và PostgreSQL đã sẵn sàng. Nếu có GEMINI_API_KEY, quá trình này gửi tiêu đề và nội dung các mục kiến thức cho Google để tạo vector. Để trống khóa nếu chỉ muốn lập chỉ mục từ khóa.

## Cấu trúc thư mục

```text
backend/knowledge/
├─ txt/          # File .txt hoặc .md (tự cắt chunk theo mục ## hoặc đoạn văn)
├─ pdf/          # File .pdf (tự trích xuất chữ bằng Python pypdf có sẵn trên máy)
├─ web/          # File .html / .htm lưu sẵn HOẶC danh sách link trong urls.txt
│  └─ urls.txt   # Mỗi dòng 1 URL (http:// hoặc https://), bỏ qua dòng # ghi chú
└─ README.md
```

## Mẹo để AI tìm chính xác hơn
- Đặt tên file rõ ràng không dấu (vd: `chinh-sach-ban-quyen.pdf`, `dieu-khoan-su-dung.md`).
- Với file `.md`, nên chia mục bằng tiêu đề `## Tên mục` để mỗi đoạn (chunk) gọn, đúng ý.
- Với file `.pdf` scan bằng hình ảnh (không bôi đen copy chữ được), cần OCR trước khi thả vào `pdf/`.
- Với `web/urls.txt`, chỉ điền link công khai không cần đăng nhập và không chặn bot.

## Nguồn về quyền tác giả và quyền liên quan

Thư mục sources lưu hai bản PDF đầy đủ từ Cổng Thông tin điện tử Chính phủ.

- [Luật Sở hữu trí tuệ hợp nhất 160/2026](https://vanban.chinhphu.vn/?docid=219876&pageid=27160) trong 160-vbhn-vpqh.pdf, tập trung vào Điều 26 và Điều 33.
- [Nghị định hợp nhất 6154/2026](https://vanban.chinhphu.vn/?docid=219630&pageid=27160) trong 6154-vbhn-bvhttdl.pdf, tập trung vào Điều 34 khoản 1 và 2.

Đồng bộ dùng bốn bản tóm tắt trong sources/articles.json kèm liên kết nguồn. Hai tệp PDF dùng để đối chiếu. Không lập chỉ mục toàn văn hai tệp này vì có nhiều nội dung ngoài lĩnh vực âm nhạc và lỗi tách chữ. Kiểm tra bản gốc trước khi áp dụng cho hợp đồng cụ thể. Tệp txt/chinh-sach-mau.md được bỏ qua khi đồng bộ mới. Lệnh đồng bộ cập nhật hoặc thêm tài liệu, không tự xóa tài liệu cũ.

Bản Community cục bộ trên máy này nằm ở backend/.neo4j-community và dùng database melobiz. Khi cần khởi động lại, chạy từ thư mục gốc với Java 21 và cổng 7474, 7687 còn trống.

```sh
backend/.neo4j-community/bin/neo4j console
```

Giữ cửa sổ chạy Neo4j mở. Trong cửa sổ khác chạy lệnh đồng bộ bên trên. Kiểm tra trạng thái ở http://localhost:4000/api/v1/ai/status. Bản Docker dùng volume riêng và cần đồng bộ riêng nếu chuyển sang Docker.
