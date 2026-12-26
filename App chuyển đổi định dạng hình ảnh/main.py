"""
Entry point khởi chạy ứng dụng ImageConverter Pro.
"""

from __future__ import annotations

import sys


def main() -> int:
    try:
        from PyQt6.QtWidgets import QApplication
    except ImportError:
        print(
            "Lỗi: Chưa cài đặt PyQt6. Hãy chạy script setup_and_run.sh (macOS/Linux) "
            "hoặc setup_and_run.bat (Windows), hoặc chạy: pip install -r requirements.txt",
            file=sys.stderr,
        )
        return 1

    from src.config import APP_NAME
    from src.ui.main_window import MainWindow

    app = QApplication(sys.argv)
    app.setApplicationName(APP_NAME)
    app.setStyle("Fusion")

    window = MainWindow()
    window.show()
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
