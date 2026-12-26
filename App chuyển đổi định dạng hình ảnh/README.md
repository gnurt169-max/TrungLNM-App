# ImageConverter Pro — Ứng dụng Chuyển Đổi Hình Ảnh Hàng Loạt Chất Lượng Cao (Offline)

Ứng dụng desktop chạy **100% offline** viết bằng **Python + PyQt6 + Pillow + pillow-heif**, cho phép chuyển đổi hai chiều giữa các định dạng hình ảnh phổ biến mà vẫn **bảo toàn chất lượng tối đa**, **EXIF (ngày chụp, thông số máy ảnh, GPS)** và **ICC Color Profile (dải màu gốc Display P3 / AdobeRGB / sRGB)**.

---

## 1. Tính năng nổi bật

- **Chuyển đổi hai chiều linh hoạt:** `HEIC`, `HEIF`, `JPG/JPEG`, `PNG`, `WEBP`, `BMP`, `TIFF`.
- **Xử lý hàng loạt (Batch Processing):**
  - Chọn nhiều file cùng lúc hoặc chọn nguyên thư mục (tùy chọn quét cả thư mục con).
  - Hỗ trợ **Kéo & Thả (Drag & Drop)** trực tiếp file hoặc thư mục vào cửa sổ ứng dụng.
- **Bảo toàn chất lượng & Metadata gốc:**
  - **JPG:** Thanh trượt chất lượng `1% – 100%` (mặc định `95%`), tự động tắt chroma subsampling (`subsampling=0` = `4:4:4`) để giữ độ sắc nét tối đa, tối ưu hóa bảng Huffman (`optimize=True`).
  - **WEBP / HEIC / HEIF:** Hỗ trợ cả thanh trượt chất lượng và chế độ **Lossless (Không mất dữ liệu)** (`quality=-1` trên `pillow-heif`, `lossless=True` trên `WEBP`).
  - **PNG / TIFF / BMP:** Nén không mất dữ liệu (Lossless).
  - **EXIF & ICC Color Profile:** Tự động sao chép toàn bộ thông số máy ảnh, ngày chụp, GPS và dải màu gốc sang file đích.
- **Lưu trữ thông minh:**
  - Mặc định tự tạo thư mục `Converted_Images` ngay tại thư mục chứa ảnh gốc, hoặc chọn thư mục đầu ra tùy chỉnh.
  - Giữ nguyên tên file gốc, chỉ đổi phần mở rộng. Nếu trùng tên sẽ tự động thêm hậu tố `_1`, `_2`... (tuyệt đối không ghi đè).
- **Giao diện hiện đại & Đa luồng:**
  - Hỗ trợ **Dark Mode** (mặc định) và **Light Mode**.
  - Chạy song song đa luồng (`QThread` + `ThreadPoolExecutor`), giao diện mượt mà không bị treo (`Not Responding`).
  - Thanh tiến trình `%` theo thời gian thực và nút **Mở thư mục chứa ảnh** ngay khi hoàn tất.

---

## 2. Cấu trúc thư mục dự án

```text
App chuyển đổi định dạng hình ảnh/
├── main.py                  # Entry point khởi chạy ứng dụng
├── requirements.txt         # Danh sách thư viện Python cần thiết
├── setup_and_run.sh         # Script cài thư viện & chạy tự động (macOS / Linux)
├── setup_and_run.bat        # Script cài thư viện & chạy tự động (Windows)
├── build_exe.bat            # Script đóng gói file .exe độc lập (Windows)
├── build_mac.sh             # Script đóng gói file .app độc lập (macOS)
├── README.md                # Tài liệu hướng dẫn chi tiết
├── src/
│   ├── __init__.py
│   ├── config.py            # Hằng số định dạng, cấu hình chất lượng mặc định
│   ├── converter.py         # Core engine chuyển đổi ảnh, EXIF/ICC, chống ghi đè
│   ├── worker.py            # Worker đa luồng (QThread + ThreadPoolExecutor)
│   └── ui/
│       ├── __init__.py
│       ├── styles.py        # QSS giao diện Dark Mode & Light Mode
│       ├── drop_zone.py     # Widget vùng Kéo & Thả (Drag & Drop)
│       └── main_window.py   # Cửa sổ giao diện chính
└── tests/
    └── test_converter.py    # Bộ unit test kiểm thử chuyển đổi 2 chiều & metadata
```

---

## 3. Hướng dẫn cài đặt & chạy ứng dụng

> **Yêu cầu:** Python **3.10 trở lên** (khuyên dùng Python 3.11 – 3.13).

### Cách 1: Chạy tự động (Khuyên dùng)

- **Trên macOS / Linux:**
  ```bash
  chmod +x setup_and_run.sh
  ./setup_and_run.sh
  ```
- **Trên Windows:**
  Nhấp đúp chuột vào file `setup_and_run.bat` (script sẽ tự tạo môi trường ảo `.venv`, cài đặt `PyQt6`, `Pillow`, `pillow-heif` và mở ứng dụng ngay).

### Cách 2: Cài đặt thủ công qua Terminal

```bash
python3 -m venv .venv

# Kích hoạt môi trường ảo:
# - macOS / Linux:
source .venv/bin/activate
# - Windows (PowerShell):
# .venv\Scripts\Activate.ps1

pip install -r requirements.txt
python main.py
```

---

## 4. Hướng dẫn đóng gói thành file thực thi độc lập (`.exe` / `.app`)

### Đóng gói thành file `.exe` trên Windows (PyInstaller)

**Cách nhanh:** Nhấp đúp chạy file `build_exe.bat`.

**Hoặc chạy lệnh thủ công trong Command Prompt / PowerShell:**
```bat
pip install -r requirements.txt pyinstaller

pyinstaller --noconfirm --clean --windowed --onefile ^
    --name "ImageConverterPro" ^
    --collect-all pillow_heif ^
    main.py
```

- `--windowed`: Ẩn cửa sổ đen Terminal/Console khi mở app.
- `--onefile`: Gộp toàn bộ thành **1 file `.exe` duy nhất** tại `dist\ImageConverterPro.exe`.
- `--collect-all pillow_heif`: Đảm bảo thư viện native `libheif` (xử lý ảnh HEIC của Apple) được đóng gói đầy đủ bên trong `.exe`.

Sau khi chạy xong, bạn chỉ cần copy file `dist\ImageConverterPro.exe` sang bất kỳ máy Windows nào và nhấp đúp để dùng trực tiếp mà không cần cài Python.

### Đóng gói thành file `.app` trên macOS

```bash
chmod +x build_mac.sh
./build_mac.sh
```
Ứng dụng độc lập sẽ nằm tại `dist/ImageConverterPro.app` (có thể kéo thẳng vào thư mục `Applications`).

---

## 5. Chạy kiểm thử (Unit Tests)

```bash
.venv/bin/python -m unittest discover -s tests -v
```
