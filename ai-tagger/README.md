# MeloBiz PyTorch Audio Auto-Tagger (`ai-tagger/`)

Microservice Python (PyTorch + `librosa` + FastAPI) tự động gắn nhãn metadata
(`genre`, `mood`, `energy` 1–5, `bpm`, `durationSeconds`) cho bài hát mới.

## 1. Cài đặt môi trường Python

```bash
cd ai-tagger
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## 2. Huấn luyện từ bảng đặc trưng FMA

Nguồn dữ liệu là [FMA của Defferrard, Benzi, Vandergheynst và Bresson, ISMIR 2017](https://github.com/mdeff/fma#acknowledgments-and-licenses).
Tác giả phát hành metadata theo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Quy trình này chỉ dùng các bảng metadata và đặc trưng tính sẵn. Tệp ZIP khoảng 342 MiB.

Nếu đã có `data/fma.npz`, có thể chạy ngay lệnh `train_fma.py`. Khi cài mới, chạy từ thư mục `ai-tagger/`.

```bash
mkdir -p data
curl -fL --retry 3 -C - -o data/fma_metadata.zip https://os.unil.cloud.switch.ch/fma/fma_metadata.zip
python prepare_fma.py
python train_fma.py --epochs 30 --seed 42 --test
python -m unittest -v test_fma
```

`prepare_fma.py` kiểm tra SHA-1 của bản phát hành, ghép các bảng theo `track_id`, bỏ hàng lỗi và các vector trùng nhau. Dữ liệu giữ nguyên cách chia theo nghệ sĩ của FMA. Mỗi bài chỉ đóng góp vào các tác vụ có nhãn.

| Tập | Bài | Nghệ sĩ | Có thể loại | Có mood và energy |
| --- | ---: | ---: | ---: | ---: |
| Huấn luyện | 41.806 | 7.090 | 34.457 | 10.704 |
| Chọn model | 5.797 | 591 | 5.096 | 1.106 |
| Kiểm tra | 5.639 | 614 | 4.767 | 1.292 |

Mạng PyTorch `fma-mlp-v1` học từ 340 giá trị thống kê về phổ, âm sắc và cao độ. Khi nhận tệp mới, dịch vụ tính lại các đặc trưng theo [cách trích xuất của FMA](https://github.com/mdeff/fma/blob/master/features.py) trên tối đa 30 giây giữa bài, ở 44,1 kHz. Thư viện và thời lượng phân tích có thể khác bản FMA gốc. BPM và thời lượng do `librosa` tính.

- **Thể loại** được quy về 11 nhãn MeloBiz. Với bài có nhiều nhãn, ưu tiên tag Piano hoặc Acoustic của bài và album, sau đó dùng thứ tự trong `GENRE_IDS` ở [prepare_fma.py](prepare_fma.py). Lo-fi trong FMA có thể bao gồm nhạc rock. Bossa chưa có đủ nghệ sĩ để đánh giá.
- **Energy** trên thang 1–5 bằng `1 + 4 × energy` của Echo Nest.
- **Mood** là nhãn suy ra theo bảng sau. Độ chính xác đo mức khớp với quy tắc này, chưa đo mức đồng thuận với người nghe.

| Energy gốc | Valence < 0,5 | Valence ≥ 0,5 |
| --- | --- | --- |
| Dưới 0,35 | Tĩnh tại | Thư giãn |
| Từ 0,35 đến dưới 0,70 | Ấm áp | Tươi sáng |
| Từ 0,70 | Năng lượng | Rộn ràng |

Mô hình được chọn theo tổng macro-F1 thể loại và mood trừ MAE năng lượng chia 4. Độ tin cậy của hai tác vụ phân loại được hiệu chỉnh trên tập chọn model. Dùng `--test` để đo bản cuối trên tập kiểm tra độc lập.

### Kết quả và giới hạn

Bản chạy 30 epoch chọn epoch 22. Trên các bảng FMA của 614 nghệ sĩ chưa gặp, độ chính xác thể loại đạt **43,30%** (macro-F1 0,320), mood suy ra **59,21%** (macro-F1 0,577). Sai số tuyệt đối trung bình của energy là **0,373 điểm**. Chi tiết từng lớp nằm trong [báo cáo](models/melobiz_tagger.metrics.json).

Nên dùng kết quả để gợi ý cho người duyệt. Đặc biệt, Piano và Acoustic có F1 dưới 0,05 trên tập kiểm tra. Cần đánh giá thêm trên bản thu có nhãn do MeloBiz duyệt trước khi tự động lưu. Các tệp WAV tổng hợp 6 giây trong `data/audio/` chỉ dùng thử luồng gửi nhận tệp.

Lệnh huấn luyện mặc định ghi vào `models/melobiz_tagger.pt` và `models/melobiz_tagger.metrics.json`. Dùng `--output models/thu-nghiem.pt` khi muốn lưu riêng. Git bỏ qua `data/` và các tệp `.pt`. Khởi động lại dịch vụ sau khi thay model.

### Huấn luyện CNN từ kho âm thanh riêng

Với CSV có các cột `path,genre,mood,energy`, đường dẫn tương đối tính từ thư mục chứa CSV. Nếu chỉ có thư mục phân theo thể loại, CNN chỉ học thể loại và hai đầu ra mood, energy chưa được huấn luyện.

```bash
python train.py --csv data/labels.csv --epochs 25 --batch-size 16 --output models/cnn.pt
# Hoặc
python train.py --genre-dir data/genres --epochs 25 --batch-size 16 --output models/cnn-genre.pt
```

## 3. Chạy FastAPI server

```bash
python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

Trong cửa sổ dòng lệnh khác, kiểm tra `modelLoaded` và `architecture`, sau đó gửi một tệp âm thanh.

```bash
curl -fsS http://127.0.0.1:8000/health
curl -fsS -F 'file=@bai-hat.mp3' http://127.0.0.1:8000/predict
```

FastAPI tự nhận diện cả hai kiến trúc. Đặt biến môi trường `MODEL_PATH` để dùng tệp khác. Bản sao model CNN cũ trên máy này là `models/melobiz_tagger.pre-fma.pt`.

Nếu chưa train file `melobiz_tagger.pt`, server vẫn chạy và trả `bpm`, `durationSeconds` cùng gợi ý thô (`source: "heuristic-untrained"`).

## 4. Kết nối với Backend Express

Backend đã có địa chỉ mặc định sau. Có thể cấu hình lại trong `backend/.env`.
```env
AI_TAGGER_URL=http://127.0.0.1:8000
```

Endpoint backend yêu cầu đăng nhập JWT cookie với vai trò `owner`, `admin` hoặc `manager` và giới hạn tệp 15 MB.
```http
POST http://localhost:4000/api/v1/ai/tag-track
Content-Type: application/json

{
  "fileName": "bai-hat.mp3",
  "audioBase64": "<chuỗi base64 của file audio>"
}
```
Hỗ trợ định dạng `.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`.
