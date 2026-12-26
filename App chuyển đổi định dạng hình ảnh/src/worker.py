"""
Worker đa luồng (QThread + ThreadPoolExecutor) để xử lý chuyển đổi hàng loạt
mà không làm treo giao diện người dùng (Not Responding).
"""

from __future__ import annotations

import os
import threading
import time
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from pathlib import Path

from PyQt6.QtCore import QThread, pyqtSignal

from src.converter import ConversionOptions, ConversionResult, convert_single_image


class BatchConversionWorker(QThread):
    """
    Luồng nền điều phối nhiều worker song song (ThreadPoolExecutor).
    Pillow và libheif giải phóng GIL trong quá trình encode/decode C/C++,
    nên ThreadPoolExecutor vừa tận dụng tốt đa nhân CPU vừa an toàn trên macOS/Windows.
    """

    # Tín hiệu gửi về giao diện chính (thread-safe thông qua Qt Signal/Slot)
    file_started = pyqtSignal(int)                   # index của file bắt đầu xử lý
    file_finished = pyqtSignal(int, object)          # (index, ConversionResult)
    progress_updated = pyqtSignal(int, int)          # (số file đã xong, tổng số file)
    batch_finished = pyqtSignal(int, int, int, float, object)  # (thành công, bỏ qua, lỗi, thời gian giây, thư mục đầu ra cuối)

    def __init__(
        self,
        file_paths: list[Path],
        options: ConversionOptions,
        max_workers: int | None = None,
        parent=None,
    ) -> None:
        super().__init__(parent)
        self._file_paths = list(file_paths)
        self._options = options
        cpu_count = os.cpu_count() or 4
        # Giới hạn số luồng hợp lý để tránh ngốn RAM khi xử lý ảnh độ phân giải rất lớn
        self._max_workers = max_workers or min(max(2, cpu_count), 8)
        self._cancel_event = threading.Event()

    def cancel(self) -> None:
        """Yêu cầu hủy quá trình chuyển đổi đang chạy một cách an toàn."""
        self._cancel_event.set()

    def run(self) -> None:
        total = len(self._file_paths)
        if total == 0:
            self.batch_finished.emit(0, 0, 0, 0.0, None)
            return

        start_time = time.perf_counter()
        completed = 0
        success_count = 0
        skipped_count = 0
        error_count = 0
        last_output_dir: Path | None = self._options.output_dir

        with ThreadPoolExecutor(max_workers=self._max_workers) as executor:
            pending_futures: dict[Future[ConversionResult], int] = {}
            next_index = 0

            # Nạp trước tối đa max_workers tác vụ vào pool
            while next_index < total and len(pending_futures) < self._max_workers:
                if self._cancel_event.is_set():
                    break
                idx = next_index
                next_index += 1
                self.file_started.emit(idx)
                fut = executor.submit(convert_single_image, self._file_paths[idx], self._options)
                pending_futures[fut] = idx

            while pending_futures:
                done, _ = wait(pending_futures.keys(), return_when=FIRST_COMPLETED)
                for fut in done:
                    idx = pending_futures.pop(fut)
                    try:
                        result = fut.result()
                    except Exception as exc:
                        result = ConversionResult(
                            source_path=self._file_paths[idx],
                            output_path=None,
                            success=False,
                            message=f"Lỗi không mong muốn: {exc}",
                        )

                    completed += 1
                    if result.skipped:
                        skipped_count += 1
                    elif result.success:
                        success_count += 1
                        if result.output_path is not None:
                            last_output_dir = result.output_path.parent
                    else:
                        error_count += 1

                    self.file_finished.emit(idx, result)
                    self.progress_updated.emit(completed, total)

                    # Nạp thêm tác vụ kế tiếp nếu chưa bị hủy
                    if not self._cancel_event.is_set() and next_index < total:
                        n_idx = next_index
                        next_index += 1
                        self.file_started.emit(n_idx)
                        n_fut = executor.submit(
                            convert_single_image, self._file_paths[n_idx], self._options
                        )
                        pending_futures[n_fut] = n_idx

        elapsed = time.perf_counter() - start_time
        self.batch_finished.emit(success_count, skipped_count, error_count, elapsed, last_output_dir)
