"""
Cấu hình hằng số và định nghĩa định dạng cho ứng dụng chuyển đổi hình ảnh hàng loạt.
"""

from __future__ import annotations

APP_NAME = "ImageConverter Pro"
APP_VERSION = "1.0.0"
DEFAULT_OUTPUT_SUBFOLDER = "Converted_Images"

# Các phần mở rộng đầu vào được hỗ trợ (không phân biệt chữ hoa/thường)
SUPPORTED_INPUT_EXTENSIONS: tuple[str, ...] = (
    ".heic",
    ".heif",
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".bmp",
    ".tif",
    ".tiff",
)

# Ánh xạ tên định dạng đầu ra hiển thị trên UI -> (extension mặc định, tên format trong Pillow)
OUTPUT_FORMATS: dict[str, tuple[str, str]] = {
    "JPG": (".jpg", "JPEG"),
    "PNG": (".png", "PNG"),
    "WEBP": (".webp", "WEBP"),
    "HEIC": (".heic", "HEIF"),
    "HEIF": (".heif", "HEIF"),
    "TIFF": (".tiff", "TIFF"),
    "BMP": (".bmp", "BMP"),
}

# Các phần mở rộng được coi là cùng định dạng với từng định dạng đầu ra
FORMAT_EQUIVALENT_EXTENSIONS: dict[str, set[str]] = {
    "JPG": {".jpg", ".jpeg"},
    "PNG": {".png"},
    "WEBP": {".webp"},
    "HEIC": {".heic"},
    "HEIF": {".heif"},
    "TIFF": {".tif", ".tiff"},
    "BMP": {".bmp"},
}

# Các định dạng hỗ trợ thanh trượt chất lượng (Quality 1-100%)
QUALITY_FORMATS: set[str] = {"JPG", "WEBP", "HEIC", "HEIF"}

# Các định dạng hỗ trợ tùy chọn nén không mất dữ liệu (Lossless toggle)
LOSSLESS_TOGGLE_FORMATS: set[str] = {"WEBP", "HEIC", "HEIF"}

# Các định dạng vốn dĩ luôn không mất dữ liệu
ALWAYS_LOSSLESS_FORMATS: set[str] = {"PNG", "TIFF", "BMP"}

# Các định dạng hỗ trợ lưu EXIF và ICC Color Profile qua Pillow / pillow-heif
EXIF_SUPPORTED_FORMATS: set[str] = {"JPG", "PNG", "WEBP", "HEIC", "HEIF", "TIFF"}
ICC_SUPPORTED_FORMATS: set[str] = {"JPG", "PNG", "WEBP", "HEIC", "HEIF", "TIFF"}

# Giá trị chất lượng mặc định (95% giữ nguyên chất lượng thị giác tối ưu)
DEFAULT_QUALITY = 95
