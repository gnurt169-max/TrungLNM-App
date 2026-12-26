"""
Core engine chuyển đổi định dạng hình ảnh chất lượng cao.

Tính năng nổi bật:
- Chuyển đổi hai chiều linh hoạt: HEIC, HEIF, JPG/JPEG, PNG, WEBP, BMP, TIFF.
- Bảo toàn tối đa chất lượng:
  * JPG: subsampling=0 (4:4:4) tránh nhòe màu biên, optimize=True.
  * WEBP: tùy chọn lossless hoặc quality 1-100% với method=6.
  * HEIC/HEIF: tùy chọn lossless (quality=-1) hoặc quality 1-100% với chroma 4:4:4.
  * PNG/TIFF/BMP: nén không mất dữ liệu (Lossless).
- Bảo toàn Metadata gốc: tự động sao chép EXIF (ngày chụp, thông số máy ảnh, GPS)
  và ICC Color Profile (dải màu gốc iPhone/Display P3/AdobeRGB).
- Chống ghi đè an toàn khi chạy đa luồng (thread-safe unique filename generator).
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from PIL import Image, ImageOps
import pillow_heif

from src.config import (
    DEFAULT_OUTPUT_SUBFOLDER,
    DEFAULT_QUALITY,
    EXIF_SUPPORTED_FORMATS,
    FORMAT_EQUIVALENT_EXTENSIONS,
    ICC_SUPPORTED_FORMATS,
    OUTPUT_FORMATS,
    SUPPORTED_INPUT_EXTENSIONS,
)

# Đăng ký plugin pillow-heif vào Pillow để đọc & ghi trực tiếp định dạng HEIC/HEIF của Apple
pillow_heif.register_heif_opener()

# Khóa bảo vệ khi cấp phát tên file đầu ra duy nhất giữa nhiều luồng song song
_FILENAME_LOCK = threading.Lock()


@dataclass(frozen=True)
class ConversionOptions:
    """Tùy chọn chuyển đổi cho một phiên xử lý."""

    target_format: str = "JPG"               # Khóa trong OUTPUT_FORMATS (VD: 'JPG', 'PNG', 'HEIC', ...)
    quality: int = DEFAULT_QUALITY           # Chất lượng 1 - 100 (áp dụng cho JPG, WEBP, HEIC, HEIF)
    lossless: bool = False                   # Chế độ không mất dữ liệu (cho WEBP, HEIC, HEIF)
    preserve_metadata: bool = True           # Giữ nguyên EXIF & ICC Color Profile
    output_dir: Optional[Path] = None        # None -> tạo thư mục Converted_Images tại nơi chứa ảnh gốc
    disable_chroma_subsampling: bool = True  # Tắt chroma subsampling (4:4:4) cho JPG/HEIC
    skip_same_format: bool = True            # Bỏ qua nếu file đã đúng định dạng đầu ra


@dataclass(frozen=True)
class ConversionResult:
    """Kết quả chuyển đổi của một file ảnh."""

    source_path: Path
    output_path: Optional[Path]
    success: bool
    message: str
    output_size_bytes: int = 0
    skipped: bool = False


def is_supported_image(path: Path) -> bool:
    """Kiểm tra file có phải định dạng ảnh được hỗ trợ hay không."""
    return path.is_file() and path.suffix.lower() in SUPPORTED_INPUT_EXTENSIONS


def is_same_target_format(source_path: Path, target_format: str) -> bool:
    """Kiểm tra file nguồn có đang ở đúng định dạng đầu ra mục tiêu hay không."""
    ext = source_path.suffix.lower()
    return ext in FORMAT_EQUIVALENT_EXTENSIONS.get(target_format.upper(), set())


def scan_folder_for_images(folder: Path, recursive: bool = True) -> list[Path]:
    """Quét thư mục để lấy danh sách các file ảnh hợp lệ (sắp xếp theo tên)."""
    if not folder.is_dir():
        return []
    iterator = folder.rglob("*") if recursive else folder.iterdir()
    files: list[Path] = []
    for p in iterator:
        if not is_supported_image(p):
            continue
        # Tránh quét lại thư mục Converted_Images nằm bên trong thư mục đang chọn
        if folder.name != DEFAULT_OUTPUT_SUBFOLDER:
            try:
                rel_parts = p.relative_to(folder).parts[:-1]
            except ValueError:
                rel_parts = ()
            if DEFAULT_OUTPUT_SUBFOLDER in rel_parts:
                continue
        files.append(p)
    files.sort(key=lambda p: str(p).lower())
    return files


def format_file_size(size_bytes: int) -> str:
    """Định dạng dung lượng file thân thiện với người dùng (B, KB, MB, GB)."""
    if size_bytes < 1024:
        return f"{size_bytes} B"
    if size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    if size_bytes < 1024 * 1024 * 1024:
        return f"{size_bytes / (1024 * 1024):.2f} MB"
    return f"{size_bytes / (1024 * 1024 * 1024):.2f} GB"


def _resolve_unique_output_path(
    source_path: Path,
    target_ext: str,
    custom_output_dir: Optional[Path],
) -> Path:
    """
    Xác định đường dẫn đầu ra an toàn, không bao giờ ghi đè file cũ.
    Nếu trùng tên sẽ tự động thêm hậu tố _1, _2, ...
    Sử dụng lock và tạo file giữ chỗ rỗng để đảm bảo an toàn tuyệt đối khi chạy đa luồng.
    """
    out_dir = custom_output_dir if custom_output_dir is not None else (
        source_path.parent / DEFAULT_OUTPUT_SUBFOLDER
    )
    out_dir.mkdir(parents=True, exist_ok=True)

    stem = source_path.stem
    with _FILENAME_LOCK:
        candidate = out_dir / f"{stem}{target_ext}"
        counter = 1
        while candidate.exists():
            candidate = out_dir / f"{stem}_{counter}{target_ext}"
            counter += 1
        # Tạo file giữ chỗ ngay trong lock để luồng khác không lấy trùng tên này
        candidate.touch(exist_ok=False)
        return candidate


def _extract_metadata(img: Image.Image) -> tuple[Optional[bytes], Optional[bytes]]:
    """
    Trích xuất dữ liệu EXIF (dạng bytes) và ICC Color Profile từ ảnh gốc.
    Trả về tuple (exif_bytes, icc_profile_bytes).
    """
    exif_bytes: Optional[bytes] = img.info.get("exif")
    if not exif_bytes:
        try:
            exif_obj = img.getexif()
            if exif_obj:
                exif_bytes = exif_obj.tobytes()
        except Exception:
            exif_bytes = None

    icc_profile: Optional[bytes] = img.info.get("icc_profile")
    return exif_bytes, icc_profile


def _flatten_alpha_to_rgb(img: Image.Image, bg_color: tuple[int, int, int] = (255, 255, 255)) -> Image.Image:
    """
    Chuyển ảnh có kênh trong suốt (RGBA, LA, P có transparency) sang RGB trên nền trắng sạch,
    tránh lỗi không lưu được JPEG/BMP hoặc hiện tượng viền/nền đen.
    """
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        background = Image.new("RGB", rgba.size, bg_color)
        background.paste(rgba, mask=rgba.getchannel("A"))
        return background
    if img.mode != "RGB":
        return img.convert("RGB")
    return img


def convert_single_image(source_path: Path, options: ConversionOptions) -> ConversionResult:
    """
    Chuyển đổi một ảnh đơn lẻ sang định dạng mục tiêu với chất lượng cao nhất
    và bảo toàn tối đa EXIF + ICC Color Profile.
    """
    if not source_path.is_file():
        return ConversionResult(
            source_path=source_path,
            output_path=None,
            success=False,
            message="Không tìm thấy file gốc.",
        )

    fmt_key = options.target_format.upper()
    if fmt_key not in OUTPUT_FORMATS:
        return ConversionResult(
            source_path=source_path,
            output_path=None,
            success=False,
            message=f"Định dạng đích không được hỗ trợ: {fmt_key}",
        )

    if options.skip_same_format and is_same_target_format(source_path, fmt_key):
        return ConversionResult(
            source_path=source_path,
            output_path=None,
            success=True,
            message=f"Bỏ qua (đã là {fmt_key})",
            skipped=True,
        )

    target_ext, pillow_format = OUTPUT_FORMATS[fmt_key]
    output_path: Optional[Path] = None

    try:
        output_path = _resolve_unique_output_path(source_path, target_ext, options.output_dir)

        with Image.open(source_path) as raw_img:
            # Trích xuất EXIF & ICC trước khi thực hiện bất kỳ thao tác convert mode nào
            exif_bytes, icc_profile = (
                _extract_metadata(raw_img) if options.preserve_metadata else (None, None)
            )

            # Nếu định dạng đích KHÔNG lưu được EXIF (như BMP) hoặc người dùng tắt preserve_metadata,
            # áp dụng exif_transpose để xoay đúng chiều ảnh thay vì để ảnh bị nằm ngang.
            will_write_exif = bool(exif_bytes) and (fmt_key in EXIF_SUPPORTED_FORMATS)
            if not will_write_exif:
                img = ImageOps.exif_transpose(raw_img)
            else:
                img = raw_img

            # Chuẩn hóa hệ màu phù hợp với định dạng đầu ra
            if fmt_key in ("JPG", "BMP"):
                img_to_save = _flatten_alpha_to_rgb(img)
            elif fmt_key in ("HEIC", "HEIF"):
                # HEIF hỗ trợ RGB và RGBA; chuyển mode lạ (CMYK, P, I;16...) về RGB/RGBA chuẩn
                if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
                    img_to_save = img.convert("RGBA")
                elif img.mode != "RGB":
                    img_to_save = img.convert("RGB")
                else:
                    img_to_save = img
            elif fmt_key == "WEBP":
                if img.mode not in ("RGB", "RGBA"):
                    has_alpha = img.mode in ("LA", "PA") or (
                        img.mode == "P" and "transparency" in img.info
                    )
                    img_to_save = img.convert("RGBA" if has_alpha else "RGB")
                else:
                    img_to_save = img
            else:
                # PNG / TIFF hỗ trợ rộng (RGB, RGBA, L, LA, I;16...)
                if img.mode == "CMYK" and fmt_key == "PNG":
                    img_to_save = img.convert("RGB")
                else:
                    img_to_save = img

            # Xây dựng tham số lưu tối ưu chất lượng theo từng định dạng
            save_kwargs: dict = {}
            quality_clamped = max(1, min(100, int(options.quality)))

            if fmt_key == "JPG":
                save_kwargs["quality"] = quality_clamped
                save_kwargs["optimize"] = True
                # subsampling=0 tương đương 4:4:4 (không nén kênh màu chroma)
                if options.disable_chroma_subsampling:
                    save_kwargs["subsampling"] = 0

            elif fmt_key == "PNG":
                # PNG luôn lossless; compress_level=6 cân bằng tốt giữa tốc độ & dung lượng
                save_kwargs["compress_level"] = 6
                save_kwargs["optimize"] = True

            elif fmt_key == "WEBP":
                save_kwargs["method"] = 6  # Nén chất lượng cao nhất
                if options.lossless:
                    save_kwargs["lossless"] = True
                    save_kwargs["quality"] = 100
                else:
                    save_kwargs["lossless"] = False
                    save_kwargs["quality"] = quality_clamped

            elif fmt_key in ("HEIC", "HEIF"):
                if options.lossless:
                    # Trong pillow-heif, quality=-1 kích hoạt chế độ nén lossless hoàn toàn
                    save_kwargs["quality"] = -1
                else:
                    save_kwargs["quality"] = quality_clamped
                if options.disable_chroma_subsampling:
                    save_kwargs["chroma"] = 444

            elif fmt_key == "TIFF":
                # Nén LZW không mất dữ liệu cho TIFF
                save_kwargs["compression"] = "tiff_lzw"

            # Gắn lại Metadata gốc (EXIF & ICC Color Profile) nếu định dạng đích hỗ trợ
            if will_write_exif and exif_bytes:
                save_kwargs["exif"] = exif_bytes
            if icc_profile and fmt_key in ICC_SUPPORTED_FORMATS:
                save_kwargs["icc_profile"] = icc_profile

            img_to_save.save(output_path, format=pillow_format, **save_kwargs)

        output_size = output_path.stat().st_size
        return ConversionResult(
            source_path=source_path,
            output_path=output_path,
            success=True,
            message=f"Hoàn tất → {output_path.name}",
            output_size_bytes=output_size,
        )

    except Exception as exc:
        # Dọn dẹp file giữ chỗ rỗng nếu quá trình chuyển đổi thất bại
        if output_path is not None and output_path.exists():
            try:
                if output_path.stat().st_size == 0:
                    output_path.unlink()
            except OSError:
                pass
        return ConversionResult(
            source_path=source_path,
            output_path=None,
            success=False,
            message=f"Lỗi: {exc}",
        )
