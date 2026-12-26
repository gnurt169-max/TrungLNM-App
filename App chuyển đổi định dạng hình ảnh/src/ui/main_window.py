"""
Cửa sổ chính của ứng dụng ImageConverter Pro (PyQt6).
"""

from __future__ import annotations

import os
import platform
import subprocess
from pathlib import Path
from typing import Optional

from PyQt6.QtCore import Qt, QSize
from PyQt6.QtGui import QColor, QDragEnterEvent, QDropEvent
from PyQt6.QtWidgets import (
    QAbstractItemView,
    QCheckBox,
    QComboBox,
    QFileDialog,
    QFrame,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QMainWindow,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QRadioButton,
    QSlider,
    QTableWidget,
    QTableWidgetItem,
    QVBoxLayout,
    QWidget,
)

from src.config import (
    ALWAYS_LOSSLESS_FORMATS,
    APP_NAME,
    APP_VERSION,
    DEFAULT_OUTPUT_SUBFOLDER,
    DEFAULT_QUALITY,
    LOSSLESS_TOGGLE_FORMATS,
    OUTPUT_FORMATS,
    QUALITY_FORMATS,
    SUPPORTED_INPUT_EXTENSIONS,
)
from src.converter import (
    ConversionOptions,
    ConversionResult,
    format_file_size,
    is_supported_image,
    scan_folder_for_images,
)
from src.ui.drop_zone import DropZoneWidget
from src.ui.styles import DARK_THEME_QSS, LIGHT_THEME_QSS
from src.worker import BatchConversionWorker


def open_folder_in_explorer(folder: Path) -> None:
    """Mở thư mục trong Finder (macOS), Explorer (Windows) hoặc File Manager (Linux)."""
    if not folder.exists():
        return
    system = platform.system()
    if system == "Windows":
        os.startfile(str(folder))  # type: ignore[attr-defined]
    elif system == "Darwin":
        subprocess.Popen(["open", str(folder)])
    else:
        subprocess.Popen(["xdg-open", str(folder)])


class MainWindow(QMainWindow):
    """Giao diện chính trực quan, hiện đại với Dark Mode, Drag & Drop và đa luồng."""

    COL_NAME = 0
    COL_FORMAT = 1
    COL_SIZE = 2
    COL_STATUS = 3
    COL_DELETE = 4

    def __init__(self) -> None:
        super().__init__()
        self.setWindowTitle(f"{APP_NAME} v{APP_VERSION} — Chuyển đổi hình ảnh hàng loạt chất lượng cao")
        self.setMinimumSize(QSize(1020, 680))
        self.resize(1120, 740)
        # Cho phép kéo thả vào bất kỳ đâu trên cửa sổ chính
        self.setAcceptDrops(True)

        self._files: list[Path] = []
        self._file_set: set[Path] = set()
        self._worker: Optional[BatchConversionWorker] = None
        self._last_output_dir: Optional[Path] = None
        self._is_dark_mode = True

        self._build_ui()
        self._apply_theme()
        self._update_format_controls()
        self._update_action_states()

    # ------------------------------------------------------------------
    # Xây dựng giao diện
    # ------------------------------------------------------------------
    def _build_ui(self) -> None:
        central = QWidget(self)
        self.setCentralWidget(central)

        root_layout = QVBoxLayout(central)
        root_layout.setContentsMargins(18, 16, 18, 16)
        root_layout.setSpacing(14)

        # 1. Header Bar
        header_layout = QHBoxLayout()
        title_box = QVBoxLayout()
        title_box.setSpacing(2)

        title_row = QHBoxLayout()
        title_row.setSpacing(10)
        lbl_title = QLabel(APP_NAME)
        lbl_title.setObjectName("TitleLabel")
        lbl_badge = QLabel("Offline • EXIF & ICC Preserved")
        lbl_badge.setObjectName("BadgeLabel")
        title_row.addWidget(lbl_title)
        title_row.addWidget(lbl_badge)
        title_row.addStretch()

        lbl_sub = QLabel(
            "Chuyển đổi hai chiều HEIC, HEIF, JPG, PNG, WEBP, BMP, TIFF hàng loạt với chất lượng tối đa"
        )
        lbl_sub.setObjectName("SubtitleLabel")

        title_box.addLayout(title_row)
        title_box.addWidget(lbl_sub)

        self.btn_theme = QPushButton("☀ Giao diện Sáng")
        self.btn_theme.setFixedHeight(34)
        self.btn_theme.clicked.connect(self._toggle_theme)

        header_layout.addLayout(title_box)
        header_layout.addStretch()
        header_layout.addWidget(self.btn_theme)
        root_layout.addLayout(header_layout)

        # 2. Khu vực chính: Trái (Danh sách file & Drag-Drop) | Phải (Cài đặt chuyển đổi)
        body_layout = QHBoxLayout()
        body_layout.setSpacing(14)

        # --- Cột trái ---
        left_card = QFrame()
        left_card.setObjectName("Card")
        left_layout = QVBoxLayout(left_card)
        left_layout.setContentsMargins(14, 14, 14, 14)
        left_layout.setSpacing(10)

        self.drop_zone = DropZoneWidget()
        self.drop_zone.paths_dropped.connect(self._add_paths)
        self.drop_zone.clicked.connect(self._select_files)
        left_layout.addWidget(self.drop_zone)

        # Thanh công cụ thêm / xóa file
        toolbar_layout = QHBoxLayout()
        toolbar_layout.setSpacing(8)

        self.btn_add_files = QPushButton("+ Chọn nhiều file")
        self.btn_add_files.clicked.connect(self._select_files)

        self.btn_add_folder = QPushButton("📁 Chọn thư mục")
        self.btn_add_folder.clicked.connect(self._select_folder)

        self.chk_recursive = QCheckBox("Quét thư mục con")
        self.chk_recursive.setChecked(True)

        self.btn_clear_all = QPushButton("Xóa tất cả")
        self.btn_clear_all.setObjectName("DangerButton")
        self.btn_clear_all.clicked.connect(self._clear_all_files)

        toolbar_layout.addWidget(self.btn_add_files)
        toolbar_layout.addWidget(self.btn_add_folder)
        toolbar_layout.addWidget(self.chk_recursive)
        toolbar_layout.addStretch()
        toolbar_layout.addWidget(self.btn_clear_all)
        left_layout.addLayout(toolbar_layout)

        # Bảng hiển thị danh sách file
        self.table = QTableWidget(0, 5)
        self.table.setHorizontalHeaderLabels(
            ["Tên file", "Định dạng", "Dung lượng", "Trạng thái", ""]
        )
        self.table.setAlternatingRowColors(True)
        self.table.setSelectionBehavior(QAbstractItemView.SelectionBehavior.SelectRows)
        self.table.setEditTriggers(QAbstractItemView.EditTrigger.NoEditTriggers)
        self.table.verticalHeader().setVisible(False)
        self.table.verticalHeader().setDefaultSectionSize(34)

        header = self.table.horizontalHeader()
        header.setSectionResizeMode(self.COL_NAME, QHeaderView.ResizeMode.Stretch)
        header.setSectionResizeMode(self.COL_FORMAT, QHeaderView.ResizeMode.ResizeToContents)
        header.setSectionResizeMode(self.COL_SIZE, QHeaderView.ResizeMode.ResizeToContents)
        header.setSectionResizeMode(self.COL_STATUS, QHeaderView.ResizeMode.Interactive)
        header.resizeSection(self.COL_STATUS, 185)
        header.setSectionResizeMode(self.COL_DELETE, QHeaderView.ResizeMode.Fixed)
        header.resizeSection(self.COL_DELETE, 44)

        left_layout.addWidget(self.table, stretch=1)

        self.lbl_file_summary = QLabel("Chưa có file nào được chọn.")
        self.lbl_file_summary.setObjectName("MutedLabel")
        left_layout.addWidget(self.lbl_file_summary)

        body_layout.addWidget(left_card, stretch=3)

        # --- Cột phải: Bảng cấu hình chuyển đổi ---
        right_card = QFrame()
        right_card.setObjectName("Card")
        right_card.setFixedWidth(340)
        right_layout = QVBoxLayout(right_card)
        right_layout.setContentsMargins(16, 16, 16, 16)
        right_layout.setSpacing(14)

        # Nhóm 1: Định dạng đầu ra
        lbl_fmt_title = QLabel("1. Định dạng đầu ra")
        lbl_fmt_title.setObjectName("SectionTitle")
        right_layout.addWidget(lbl_fmt_title)

        self.combo_format = QComboBox()
        for fmt in OUTPUT_FORMATS.keys():
            self.combo_format.addItem(fmt)
        self.combo_format.currentTextChanged.connect(self._update_format_controls)
        right_layout.addWidget(self.combo_format)

        self.lbl_format_hint = QLabel("")
        self.lbl_format_hint.setObjectName("MutedLabel")
        self.lbl_format_hint.setWordWrap(True)
        right_layout.addWidget(self.lbl_format_hint)

        self.chk_skip_same_format = QCheckBox("Bỏ qua file đã đúng định dạng đầu ra")
        self.chk_skip_same_format.setChecked(True)
        right_layout.addWidget(self.chk_skip_same_format)

        # Nhóm 2: Chất lượng & Bảo toàn dữ liệu
        lbl_qual_title = QLabel("2. Chất lượng & Bảo toàn gốc")
        lbl_qual_title.setObjectName("SectionTitle")
        right_layout.addWidget(lbl_qual_title)

        qual_header = QHBoxLayout()
        lbl_q = QLabel("Chất lượng nén:")
        lbl_q.setStyleSheet("background: transparent;")
        self.lbl_quality_val = QLabel(f"{DEFAULT_QUALITY}%")
        self.lbl_quality_val.setObjectName("QualityValue")
        qual_header.addWidget(lbl_q)
        qual_header.addStretch()
        qual_header.addWidget(self.lbl_quality_val)
        right_layout.addLayout(qual_header)

        self.slider_quality = QSlider(Qt.Orientation.Horizontal)
        self.slider_quality.setRange(1, 100)
        self.slider_quality.setValue(DEFAULT_QUALITY)
        self.slider_quality.valueChanged.connect(self._on_quality_changed)
        right_layout.addWidget(self.slider_quality)

        preset_row = QHBoxLayout()
        preset_row.setSpacing(6)
        self.btn_q90 = QPushButton("90%")
        self.btn_q95 = QPushButton("95% (Khuyên dùng)")
        self.btn_q100 = QPushButton("100%")
        for btn, val in ((self.btn_q90, 90), (self.btn_q95, 95), (self.btn_q100, 100)):
            btn.setFixedHeight(28)
            btn.clicked.connect(lambda _, v=val: self.slider_quality.setValue(v))
            preset_row.addWidget(btn)
        right_layout.addLayout(preset_row)

        self.chk_lossless = QCheckBox("Chế độ Lossless (Không mất dữ liệu)")
        self.chk_lossless.setChecked(False)
        self.chk_lossless.toggled.connect(self._update_format_controls)
        right_layout.addWidget(self.chk_lossless)

        self.chk_no_subsampling = QCheckBox("Tắt nén màu Chroma (4:4:4 — Sắc nét tối đa)")
        self.chk_no_subsampling.setChecked(True)
        right_layout.addWidget(self.chk_no_subsampling)

        self.chk_metadata = QCheckBox("Giữ nguyên Metadata (EXIF, GPS & ICC Color Profile)")
        self.chk_metadata.setChecked(True)
        right_layout.addWidget(self.chk_metadata)

        # Nhóm 3: Thư mục lưu trữ
        lbl_out_title = QLabel("3. Nơi lưu ảnh đầu ra")
        lbl_out_title.setObjectName("SectionTitle")
        right_layout.addWidget(lbl_out_title)

        self.radio_default_dir = QRadioButton(
            f"Tự động tạo thư mục '{DEFAULT_OUTPUT_SUBFOLDER}' cạnh ảnh gốc"
        )
        self.radio_default_dir.setChecked(True)
        self.radio_default_dir.toggled.connect(self._update_output_dir_controls)

        self.radio_custom_dir = QRadioButton("Chọn thư mục lưu tùy chỉnh:")
        self.radio_custom_dir.toggled.connect(self._update_output_dir_controls)

        right_layout.addWidget(self.radio_default_dir)
        right_layout.addWidget(self.radio_custom_dir)

        custom_dir_row = QHBoxLayout()
        self.edit_output_dir = QLineEdit()
        self.edit_output_dir.setPlaceholderText("Chưa chọn thư mục...")
        self.edit_output_dir.setReadOnly(True)
        self.btn_browse_out = QPushButton("Chọn...")
        self.btn_browse_out.clicked.connect(self._select_output_folder)
        custom_dir_row.addWidget(self.edit_output_dir, stretch=1)
        custom_dir_row.addWidget(self.btn_browse_out)
        right_layout.addLayout(custom_dir_row)

        lbl_naming_hint = QLabel(
            "• Tự giữ tên file gốc, chỉ đổi đuôi mở rộng.\n"
            "• Trùng tên tự động thêm hậu tố _1, _2 (không ghi đè)."
        )
        lbl_naming_hint.setObjectName("MutedLabel")
        right_layout.addWidget(lbl_naming_hint)

        right_layout.addStretch()
        body_layout.addWidget(right_card)
        root_layout.addLayout(body_layout, stretch=1)

        # 3. Thanh tiến trình & Nút hành động dưới cùng
        footer_card = QFrame()
        footer_card.setObjectName("Card")
        footer_layout = QVBoxLayout(footer_card)
        footer_layout.setContentsMargins(14, 12, 14, 12)
        footer_layout.setSpacing(10)

        self.progress_bar = QProgressBar()
        self.progress_bar.setRange(0, 100)
        self.progress_bar.setValue(0)
        self.progress_bar.setFormat("%p%")
        footer_layout.addWidget(self.progress_bar)

        action_row = QHBoxLayout()
        action_row.setSpacing(10)

        self.lbl_status = QLabel("Sẵn sàng chuyển đổi.")
        self.lbl_status.setObjectName("MutedLabel")

        self.btn_open_output = QPushButton("📂 Mở thư mục chứa ảnh")
        self.btn_open_output.setObjectName("SuccessButton")
        self.btn_open_output.setVisible(False)
        self.btn_open_output.clicked.connect(self._open_last_output_folder)

        self.btn_cancel = QPushButton("Hủy")
        self.btn_cancel.setObjectName("DangerButton")
        self.btn_cancel.setVisible(False)
        self.btn_cancel.clicked.connect(self._cancel_conversion)

        self.btn_convert = QPushButton("Bắt đầu chuyển đổi")
        self.btn_convert.setObjectName("PrimaryButton")
        self.btn_convert.setMinimumWidth(190)
        self.btn_convert.clicked.connect(self._start_conversion)

        action_row.addWidget(self.lbl_status, stretch=1)
        action_row.addWidget(self.btn_open_output)
        action_row.addWidget(self.btn_cancel)
        action_row.addWidget(self.btn_convert)
        footer_layout.addLayout(action_row)

        root_layout.addWidget(footer_card)

        self._update_output_dir_controls()

    # ------------------------------------------------------------------
    # Theme & Điều khiển giao diện
    # ------------------------------------------------------------------
    def _apply_theme(self) -> None:
        if self._is_dark_mode:
            self.setStyleSheet(DARK_THEME_QSS)
            self.btn_theme.setText("☀ Giao diện Sáng")
        else:
            self.setStyleSheet(LIGHT_THEME_QSS)
            self.btn_theme.setText("☾ Giao diện Tối")

    def _toggle_theme(self) -> None:
        self._is_dark_mode = not self._is_dark_mode
        self._apply_theme()

    def _on_quality_changed(self, value: int) -> None:
        self.lbl_quality_val.setText(f"{value}%")

    def _update_format_controls(self) -> None:
        fmt = self.combo_format.currentText()
        supports_quality = fmt in QUALITY_FORMATS
        supports_lossless_toggle = fmt in LOSSLESS_TOGGLE_FORMATS
        is_always_lossless = fmt in ALWAYS_LOSSLESS_FORMATS

        # Xử lý checkbox Lossless
        self.chk_lossless.blockSignals(True)
        if is_always_lossless:
            self.chk_lossless.setChecked(True)
            self.chk_lossless.setEnabled(False)
        elif supports_lossless_toggle:
            self.chk_lossless.setEnabled(True)
        else:
            self.chk_lossless.setChecked(False)
            self.chk_lossless.setEnabled(False)
        self.chk_lossless.blockSignals(False)

        # Thanh trượt Quality chỉ bật khi định dạng hỗ trợ quality VÀ không ở chế độ Lossless
        quality_active = supports_quality and not self.chk_lossless.isChecked()
        self.slider_quality.setEnabled(quality_active)
        for btn in (self.btn_q90, self.btn_q95, self.btn_q100):
            btn.setEnabled(quality_active)

        # Chroma subsampling 4:4:4 áp dụng cho JPG và HEIC/HEIF
        chroma_applicable = fmt in ("JPG", "HEIC", "HEIF") and not self.chk_lossless.isChecked()
        self.chk_no_subsampling.setEnabled(chroma_applicable)

        # Gợi ý ngắn gọn theo từng định dạng
        hints = {
            "JPG": "Tương thích mọi thiết bị. Bật 4:4:4 + chất lượng 95-100% để giữ độ nét tối đa.",
            "PNG": "Luôn không mất dữ liệu (Lossless), hỗ trợ kênh trong suốt, EXIF & ICC Profile.",
            "WEBP": "Dung lượng nhỏ hơn JPG/PNG, hỗ trợ cả Lossless và tùy chỉnh chất lượng.",
            "HEIC": "Định dạng chuẩn Apple hiệu suất cao, hỗ trợ Lossless và giữ trọn màu Display P3.",
            "HEIF": "Chuẩn nén thế hệ mới (tương đương HEIC), hỗ trợ Lossless & đầy đủ Metadata.",
            "TIFF": "Nén LZW không mất dữ liệu — phù hợp in ấn & lưu trữ chuyên nghiệp.",
            "BMP": "Ảnh bitmap không nén (Lossless). Lưu ý: định dạng BMP không lưu được EXIF.",
        }
        self.lbl_format_hint.setText(hints.get(fmt, ""))

    def _update_output_dir_controls(self) -> None:
        is_custom = self.radio_custom_dir.isChecked()
        self.edit_output_dir.setEnabled(is_custom)
        self.btn_browse_out.setEnabled(is_custom)

    def _update_action_states(self) -> None:
        is_running = self._worker is not None and self._worker.isRunning()
        has_files = len(self._files) > 0

        self.btn_convert.setEnabled(has_files and not is_running)
        self.btn_clear_all.setEnabled(has_files and not is_running)
        self.btn_add_files.setEnabled(not is_running)
        self.btn_add_folder.setEnabled(not is_running)
        self.combo_format.setEnabled(not is_running)
        self.chk_skip_same_format.setEnabled(not is_running)
        self.btn_cancel.setVisible(is_running)

        total_size = sum(p.stat().st_size for p in self._files if p.exists())
        if has_files:
            self.lbl_file_summary.setText(
                f"Đã chọn {len(self._files)} file — Tổng dung lượng: {format_file_size(total_size)}"
            )
        else:
            self.lbl_file_summary.setText("Chưa có file nào được chọn.")

    # ------------------------------------------------------------------
    # Kéo thả (Drag & Drop) trên toàn cửa sổ
    # ------------------------------------------------------------------
    def dragEnterEvent(self, event: QDragEnterEvent) -> None:
        if event.mimeData().hasUrls():
            event.acceptProposedAction()
        else:
            event.ignore()

    def dropEvent(self, event: QDropEvent) -> None:
        if not event.mimeData().hasUrls():
            event.ignore()
            return
        paths = [
            Path(url.toLocalFile())
            for url in event.mimeData().urls()
            if url.isLocalFile() and url.toLocalFile()
        ]
        if paths:
            event.acceptProposedAction()
            self._add_paths(paths)

    # ------------------------------------------------------------------
    # Chọn file, chọn thư mục & quản lý danh sách
    # ------------------------------------------------------------------
    def _select_files(self) -> None:
        if self._worker and self._worker.isRunning():
            return
        patterns = " ".join(f"*{ext}" for ext in SUPPORTED_INPUT_EXTENSIONS)
        file_filter = f"Hình ảnh hỗ trợ ({patterns});;Tất cả file (*.*)"
        selected, _ = QFileDialog.getOpenFileNames(
            self, "Chọn nhiều hình ảnh để chuyển đổi", "", file_filter
        )
        if selected:
            self._add_paths([Path(p) for p in selected])

    def _select_folder(self) -> None:
        if self._worker and self._worker.isRunning():
            return
        folder = QFileDialog.getExistingDirectory(self, "Chọn thư mục chứa hình ảnh")
        if folder:
            self._add_paths([Path(folder)])

    def _select_output_folder(self) -> None:
        folder = QFileDialog.getExistingDirectory(self, "Chọn thư mục lưu ảnh đầu ra")
        if folder:
            self.edit_output_dir.setText(folder)

    def _add_paths(self, paths: list[Path]) -> None:
        if self._worker and self._worker.isRunning():
            return

        recursive = self.chk_recursive.isChecked()
        candidate_files: list[Path] = []
        for path in paths:
            if path.is_dir():
                candidate_files.extend(scan_folder_for_images(path, recursive=recursive))
            elif is_supported_image(path):
                candidate_files.append(path)

        added = 0
        for file_path in candidate_files:
            resolved = file_path.resolve()
            if resolved in self._file_set:
                continue
            self._file_set.add(resolved)
            self._files.append(resolved)
            self._append_table_row(resolved)
            added += 1

        if added == 0 and paths:
            self.lbl_status.setText(
                "Không tìm thấy ảnh mới hợp lệ (hoặc các file đã có trong danh sách)."
            )
        elif added > 0:
            self.lbl_status.setText(f"Đã thêm {added} file vào danh sách.")
            self.progress_bar.setValue(0)
            self.btn_open_output.setVisible(False)

        self._update_action_states()

    def _append_table_row(self, file_path: Path) -> None:
        row = self.table.rowCount()
        self.table.insertRow(row)

        name_item = QTableWidgetItem(file_path.name)
        name_item.setToolTip(str(file_path))

        fmt_item = QTableWidgetItem(file_path.suffix.lstrip(".").upper())
        fmt_item.setTextAlignment(Qt.AlignmentFlag.AlignCenter)

        size_str = format_file_size(file_path.stat().st_size) if file_path.exists() else "—"
        size_item = QTableWidgetItem(size_str)
        size_item.setTextAlignment(Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter)

        status_item = QTableWidgetItem("Sẵn sàng")
        status_item.setTextAlignment(Qt.AlignmentFlag.AlignCenter)

        btn_remove = QPushButton("✕")
        btn_remove.setObjectName("RowDeleteButton")
        btn_remove.setToolTip("Xóa file này khỏi danh sách")
        btn_remove.setFixedSize(28, 24)
        btn_remove.clicked.connect(lambda _, p=file_path: self._remove_file(p))

        self.table.setItem(row, self.COL_NAME, name_item)
        self.table.setItem(row, self.COL_FORMAT, fmt_item)
        self.table.setItem(row, self.COL_SIZE, size_item)
        self.table.setItem(row, self.COL_STATUS, status_item)
        self.table.setCellWidget(row, self.COL_DELETE, btn_remove)

    def _remove_file(self, file_path: Path) -> None:
        if self._worker and self._worker.isRunning():
            return
        if file_path not in self._file_set:
            return
        idx = self._files.index(file_path)
        self._files.pop(idx)
        self._file_set.remove(file_path)
        self.table.removeRow(idx)
        self._update_action_states()

    def _clear_all_files(self) -> None:
        if self._worker and self._worker.isRunning():
            return
        self._files.clear()
        self._file_set.clear()
        self.table.setRowCount(0)
        self.progress_bar.setValue(0)
        self.btn_open_output.setVisible(False)
        self.lbl_status.setText("Đã xóa toàn bộ danh sách.")
        self._update_action_states()

    # ------------------------------------------------------------------
    # Khởi chạy & theo dõi quá trình chuyển đổi đa luồng
    # ------------------------------------------------------------------
    def _start_conversion(self) -> None:
        if not self._files:
            return

        output_dir: Optional[Path] = None
        if self.radio_custom_dir.isChecked():
            dir_text = self.edit_output_dir.text().strip()
            if not dir_text:
                QMessageBox.warning(
                    self,
                    "Chưa chọn thư mục đầu ra",
                    "Vui lòng chọn thư mục lưu ảnh đầu ra hoặc chuyển sang chế độ mặc định.",
                )
                return
            output_dir = Path(dir_text)
        else:
            # Gom toàn bộ ảnh (kể cả từ thư mục con) xuất vào cùng 1 thư mục Converted_Images
            try:
                common_parent = Path(os.path.commonpath([str(p.parent) for p in self._files]))
                output_dir = common_parent / DEFAULT_OUTPUT_SUBFOLDER
            except ValueError:
                output_dir = None

        options = ConversionOptions(
            target_format=self.combo_format.currentText(),
            quality=self.slider_quality.value(),
            lossless=self.chk_lossless.isChecked(),
            preserve_metadata=self.chk_metadata.isChecked(),
            output_dir=output_dir,
            disable_chroma_subsampling=self.chk_no_subsampling.isChecked(),
            skip_same_format=self.chk_skip_same_format.isChecked(),
        )

        # Reset trạng thái các dòng về chờ xử lý
        for row in range(self.table.rowCount()):
            item = self.table.item(row, self.COL_STATUS)
            if item:
                item.setText("Đang chờ...")
                item.setForeground(QColor("#94A3B8"))

        self.progress_bar.setValue(0)
        self.btn_open_output.setVisible(False)
        self.lbl_status.setText(f"Đang chuyển đổi 0 / {len(self._files)} file...")

        self._worker = BatchConversionWorker(self._files, options, parent=self)
        self._worker.file_started.connect(self._on_file_started)
        self._worker.file_finished.connect(self._on_file_finished)
        self._worker.progress_updated.connect(self._on_progress_updated)
        self._worker.batch_finished.connect(self._on_batch_finished)
        self._worker.start()

        self._update_action_states()

    def _cancel_conversion(self) -> None:
        if self._worker and self._worker.isRunning():
            self._worker.cancel()
            self.lbl_status.setText("Đang hủy các tác vụ còn lại...")
            self.btn_cancel.setEnabled(False)

    def _on_file_started(self, index: int) -> None:
        item = self.table.item(index, self.COL_STATUS)
        if item:
            item.setText("Đang xử lý...")
            item.setForeground(QColor("#38BDF8"))

    def _on_file_finished(self, index: int, result: ConversionResult) -> None:
        item = self.table.item(index, self.COL_STATUS)
        if not item:
            return
        if result.skipped:
            item.setText("⊘ Bỏ qua")
            item.setForeground(QColor("#F59E0B"))
            item.setToolTip(result.message)
        elif result.success:
            size_info = format_file_size(result.output_size_bytes)
            item.setText(f"✓ Xong ({size_info})")
            item.setForeground(QColor("#10B981"))
            if result.output_path:
                item.setToolTip(str(result.output_path))
        else:
            item.setText("✕ Lỗi")
            item.setForeground(QColor("#EF4444"))
            item.setToolTip(result.message)

    def _on_progress_updated(self, completed: int, total: int) -> None:
        percent = int((completed / total) * 100) if total > 0 else 0
        self.progress_bar.setValue(percent)
        self.lbl_status.setText(f"Đang chuyển đổi {completed} / {total} file ({percent}%)...")

    def _on_batch_finished(
        self,
        success_count: int,
        skipped_count: int,
        error_count: int,
        elapsed: float,
        last_output_dir: Optional[Path],
    ) -> None:
        self._last_output_dir = last_output_dir
        self.btn_cancel.setEnabled(True)
        self._update_action_states()

        parts = [f"Thành công: {success_count} file"]
        if skipped_count > 0:
            parts.append(f"Bỏ qua: {skipped_count} file")
        if error_count > 0:
            parts.append(f"Lỗi: {error_count} file")
        summary = f"Hoàn tất trong {elapsed:.2f}s — " + ", ".join(parts)
        self.lbl_status.setText(summary)

        if self._last_output_dir and self._last_output_dir.exists():
            self.btn_open_output.setVisible(True)

        # Hộp thoại thông báo hoàn tất kèm nút "Mở thư mục chứa ảnh"
        msg = QMessageBox(self)
        msg.setWindowTitle("Hoàn tất chuyển đổi")
        msg.setIcon(
            QMessageBox.Icon.Information if error_count == 0 else QMessageBox.Icon.Warning
        )
        msg.setText(f"Đã chuyển đổi xong {success_count} ảnh trong {elapsed:.2f} giây.")
        details = []
        if skipped_count > 0:
            details.append(f"• Đã bỏ qua {skipped_count} file vì đã đúng định dạng đầu ra.")
        if error_count > 0:
            details.append(f"• Số file gặp lỗi: {error_count} (di chuột vào cột Trạng thái để xem chi tiết).")
        if self._last_output_dir:
            details.append(f"• Thư mục lưu ảnh: {self._last_output_dir}")
        if details:
            msg.setInformativeText("\n".join(details))

        open_btn = None
        if self._last_output_dir and self._last_output_dir.exists():
            open_btn = msg.addButton("Mở thư mục chứa ảnh", QMessageBox.ButtonRole.AcceptRole)
        msg.addButton("Đóng", QMessageBox.ButtonRole.RejectRole)
        msg.exec()

        if open_btn is not None and msg.clickedButton() == open_btn:
            self._open_last_output_folder()

    def _open_last_output_folder(self) -> None:
        if self._last_output_dir and self._last_output_dir.exists():
            open_folder_in_explorer(self._last_output_dir)

    def closeEvent(self, event) -> None:
        if self._worker and self._worker.isRunning():
            reply = QMessageBox.question(
                self,
                "Đang xử lý ảnh",
                "Quá trình chuyển đổi vẫn đang chạy. Bạn có chắc muốn hủy và thoát?",
                QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.No,
                QMessageBox.StandardButton.No,
            )
            if reply == QMessageBox.StandardButton.No:
                event.ignore()
                return
            self._worker.cancel()
            self._worker.wait(3000)
        event.accept()
