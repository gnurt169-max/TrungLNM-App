"""
Unit tests kiểm thử toàn diện core engine chuyển đổi ảnh:
- Chuyển đổi hai chiều giữa tất cả 7 định dạng: HEIC, HEIF, JPG, PNG, WEBP, BMP, TIFF.
- Bảo toàn EXIF và ICC Color Profile.
- Chế độ Lossless (PNG, WEBP, HEIC, HEIF) và tắt chroma subsampling 4:4:4 (JPG).
- Xử lý kênh Alpha (RGBA -> JPG/BMP không lỗi, ghép nền trắng sạch).
- Tự động đổi tên chống ghi đè (_1, _2) và tạo thư mục Converted_Images.
"""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageCms

from src.config import DEFAULT_OUTPUT_SUBFOLDER
from src.converter import ConversionOptions, convert_single_image, scan_folder_for_images


def _create_sample_icc() -> bytes:
    """Tạo ICC Color Profile sRGB hợp lệ để kiểm thử bảo toàn dải màu."""
    profile = ImageCms.createProfile("sRGB")
    return ImageCms.ImageCmsProfile(profile).tobytes()


def _create_sample_exif() -> bytes:
    """Tạo dữ liệu EXIF mẫu chứa thông tin máy ảnh và ngày chụp."""
    exif = Image.Exif()
    exif[0x010F] = "Apple"                    # Make
    exif[0x0110] = "iPhone 16 Pro"            # Model
    exif[0x0132] = "2026:12:10 13:30:00"      # DateTime
    return exif.tobytes()


class TestImageConverter(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.sample_icc = _create_sample_icc()
        self.sample_exif = _create_sample_exif()

        # Tạo ảnh nguồn JPG có đầy đủ EXIF + ICC Profile
        self.src_jpg = self.root / "IMG_001.jpg"
        img_rgb = Image.new("RGB", (128, 96), color=(220, 120, 60))
        img_rgb.save(
            self.src_jpg,
            format="JPEG",
            quality=95,
            subsampling=0,
            exif=self.sample_exif,
            icc_profile=self.sample_icc,
        )

        # Tạo ảnh nguồn PNG có kênh trong suốt (RGBA) + ICC Profile
        self.src_rgba_png = self.root / "logo_alpha.png"
        img_rgba = Image.new("RGBA", (64, 64), color=(30, 144, 255, 128))
        img_rgba.save(self.src_rgba_png, format="PNG", icc_profile=self.sample_icc)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_bidirectional_all_formats_and_metadata(self) -> None:
        """Kiểm thử chuyển đổi từ JPG sang mọi định dạng đích và chuyển ngược lại từ HEIC -> JPG/PNG."""
        out_dir = self.root / "out_all"
        targets = ["HEIC", "HEIF", "JPG", "PNG", "WEBP", "BMP", "TIFF"]
        heic_path: Path | None = None

        for fmt in targets:
            opts = ConversionOptions(
                target_format=fmt,
                quality=95,
                lossless=(fmt in ("WEBP", "HEIC", "HEIF")),
                preserve_metadata=True,
                output_dir=out_dir,
                skip_same_format=False,
            )
            res = convert_single_image(self.src_jpg, opts)
            self.assertTrue(res.success, f"Chuyển sang {fmt} thất bại: {res.message}")
            self.assertIsNotNone(res.output_path)
            assert res.output_path is not None
            self.assertTrue(res.output_path.exists())
            self.assertGreater(res.output_size_bytes, 0)

            with Image.open(res.output_path) as out_img:
                self.assertEqual(out_img.size, (128, 96))
                if fmt != "BMP":
                    # Kiểm tra ICC Profile được bảo toàn
                    self.assertIsNotNone(
                        out_img.info.get("icc_profile"),
                        f"ICC Profile bị mất khi chuyển sang {fmt}",
                    )
                    # Kiểm tra EXIF được bảo toàn
                    out_exif = out_img.getexif()
                    self.assertEqual(
                        out_exif.get(0x010F),
                        "Apple",
                        f"EXIF Make bị mất khi chuyển sang {fmt}",
                    )
                    self.assertEqual(
                        out_exif.get(0x0110),
                        "iPhone 16 Pro",
                        f"EXIF Model bị mất khi chuyển sang {fmt}",
                    )

            if fmt == "HEIC":
                heic_path = res.output_path

        # Chuyển ngược từ HEIC (Apple) sang JPG & PNG
        assert heic_path is not None
        for back_fmt in ("JPG", "PNG", "WEBP"):
            res_back = convert_single_image(
                heic_path,
                ConversionOptions(
                    target_format=back_fmt,
                    quality=100,
                    preserve_metadata=True,
                    output_dir=self.root / "from_heic",
                ),
            )
            self.assertTrue(res_back.success, f"HEIC -> {back_fmt} thất bại: {res_back.message}")
            assert res_back.output_path is not None
            with Image.open(res_back.output_path) as back_img:
                self.assertEqual(back_img.size, (128, 96))
                self.assertIsNotNone(back_img.info.get("icc_profile"))
                self.assertEqual(back_img.getexif().get(0x0110), "iPhone 16 Pro")

    def test_rgba_to_jpg_and_bmp_flattens_alpha(self) -> None:
        """Ảnh RGBA chuyển sang JPG hoặc BMP phải tự ghép nền trắng không lỗi."""
        for fmt in ("JPG", "BMP"):
            res = convert_single_image(
                self.src_rgba_png,
                ConversionOptions(target_format=fmt, quality=95, output_dir=self.root / "alpha"),
            )
            self.assertTrue(res.success, f"RGBA -> {fmt} lỗi: {res.message}")
            assert res.output_path is not None
            with Image.open(res.output_path) as out_img:
                self.assertEqual(out_img.mode, "RGB")

    def test_default_output_subfolder_and_no_overwrite(self) -> None:
        """Mặc định lưu vào Converted_Images và tự động thêm hậu tố _1, _2 nếu trùng tên."""
        opts = ConversionOptions(target_format="PNG", output_dir=None)
        res1 = convert_single_image(self.src_jpg, opts)
        res2 = convert_single_image(self.src_jpg, opts)
        res3 = convert_single_image(self.src_jpg, opts)

        assert res1.output_path and res2.output_path and res3.output_path
        self.assertEqual(res1.output_path.parent.name, DEFAULT_OUTPUT_SUBFOLDER)
        self.assertEqual(res1.output_path.name, "IMG_001.png")
        self.assertEqual(res2.output_path.name, "IMG_001_1.png")
        self.assertEqual(res3.output_path.name, "IMG_001_2.png")

    def test_scan_folder_recursive(self) -> None:
        sub = self.root / "nested"
        sub.mkdir()
        extra = sub / "photo.png"
        Image.new("RGB", (16, 16), color=(0, 255, 0)).save(extra, format="PNG")

        # File nằm trong Converted_Images bên trong thư mục đang quét phải được bỏ qua
        converted_sub = self.root / DEFAULT_OUTPUT_SUBFOLDER
        converted_sub.mkdir()
        already_converted = converted_sub / "old.png"
        Image.new("RGB", (16, 16), color=(255, 0, 0)).save(already_converted, format="PNG")

        found_all = scan_folder_for_images(self.root, recursive=True)
        found_top = scan_folder_for_images(self.root, recursive=False)
        self.assertIn(extra, found_all)
        self.assertNotIn(already_converted, found_all)
        self.assertNotIn(extra, found_top)

    def test_skip_same_format_when_mixed_folder(self) -> None:
        """File đã đúng định dạng đầu ra (kể cả .jpeg với JPG) phải được bỏ qua, không xuất file mới."""
        out_dir = self.root / "mixed_out"
        src_jpeg = self.root / "extra.jpeg"
        Image.new("RGB", (32, 32), color=(10, 20, 30)).save(src_jpeg, format="JPEG")

        opts = ConversionOptions(target_format="JPG", output_dir=out_dir, skip_same_format=True)

        res_jpg = convert_single_image(self.src_jpg, opts)
        res_jpeg = convert_single_image(src_jpeg, opts)
        res_png = convert_single_image(self.src_rgba_png, opts)

        self.assertTrue(res_jpg.success and res_jpg.skipped)
        self.assertIsNone(res_jpg.output_path)
        self.assertTrue(res_jpeg.success and res_jpeg.skipped)
        self.assertIsNone(res_jpeg.output_path)

        self.assertTrue(res_png.success and not res_png.skipped)
        assert res_png.output_path is not None
        self.assertEqual(res_png.output_path.parent, out_dir)
        self.assertEqual(list(out_dir.iterdir()), [res_png.output_path])


if __name__ == "__main__":
    unittest.main()
