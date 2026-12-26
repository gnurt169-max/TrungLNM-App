#!/usr/bin/env bash
set -euo pipefail

# Đóng gói ứng dụng thành file .app độc lập trên macOS
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [ ! -d ".venv" ]; then
    python3 -m venv .venv
fi

echo "[1/2] Cài đặt thư viện ứng dụng và PyInstaller..."
.venv/bin/python -m pip install --upgrade pip >/dev/null
.venv/bin/pip install -r requirements.txt pyinstaller

echo "[2/2] Đang đóng gói ImageConverterPro.app..."
.venv/bin/pyinstaller \
    --noconfirm \
    --clean \
    --windowed \
    --name "ImageConverterPro" \
    --collect-all pillow_heif \
    main.py

echo ""
echo "============================================================"
echo "Đóng gói thành công! Ứng dụng nằm tại:"
echo "  dist/ImageConverterPro.app"
echo "============================================================"
