#!/usr/bin/env bash
set -euo pipefail

# Script tự động tạo môi trường ảo (.venv), cài thư viện và chạy ứng dụng (macOS / Linux)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PYTHON_BIN="${PYTHON_BIN:-python3}"
if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
    echo "Lỗi: Không tìm thấy python3. Vui lòng cài đặt Python 3.10 trở lên."
    exit 1
fi

if [ ! -d ".venv" ]; then
    echo "[1/3] Đang tạo môi trường ảo (.venv)..."
    "$PYTHON_BIN" -m venv .venv
fi

echo "[2/3] Đang cài đặt / cập nhật thư viện từ requirements.txt..."
.venv/bin/python -m pip install --upgrade pip >/dev/null
.venv/bin/pip install -r requirements.txt

echo "[3/3] Đang khởi chạy ImageConverter Pro..."
exec .venv/bin/python main.py
