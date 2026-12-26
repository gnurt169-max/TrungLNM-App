@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion

REM Tự động tìm Python, tạo môi trường ảo riêng cho Windows (.venv_win), cài thư viện và chạy app
cd /d "%~dp0"

set "PY_BIN="
set "PY_ARGS="

REM Ưu tiên Python Launcher (py -3), sau đó đến python (tránh WindowsApps Store stub)
py -3 --version >nul 2>&1
if not errorlevel 1 (
    set "PY_BIN=py"
    set "PY_ARGS=-3"
) else (
    for /f "delims=" %%I in ('where python 2^>nul') do (
        echo "%%I" | findstr /i "WindowsApps" >nul
        if errorlevel 1 (
            "%%I" --version >nul 2>&1
            if not errorlevel 1 (
                set "PY_BIN=%%I"
                goto :found_python
            )
        )
    )
)

:found_python
if not defined PY_BIN (
    echo [CẢNH BÁO] Máy chưa cài Python 3.10+.
    where winget >nul 2>&1
    if not errorlevel 1 (
        echo Đang tự động cài đặt Python 3.12 qua winget...
        winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
        if not errorlevel 1 (
            echo Cài Python xong. Vui lòng đóng cửa sổ này và mở lại setup_and_run.bat!
            pause
            exit /b 0
        )
    )
    echo [LỖI] Không tìm thấy Python. Vui lòng tải Python 3.10+ tại https://www.python.org/downloads/
    echo (Nhớ tích chọn "Add Python to PATH" khi cài đặt).
    pause
    exit /b 1
)

if not exist ".venv_win\Scripts\python.exe" (
    echo [1/3] Đang tạo môi trường ảo cho Windows (.venv_win^)...
    "%PY_BIN%" %PY_ARGS% -m venv .venv_win
    if errorlevel 1 (
        echo [LỖI] Không thể tạo môi trường ảo .venv_win.
        pause
        exit /b 1
    )
)

echo [2/3] Đang kiểm tra / cài đặt thư viện từ requirements.txt...
.venv_win\Scripts\python.exe -m pip install --upgrade pip >nul 2>&1
.venv_win\Scripts\pip.exe install -r requirements.txt
if errorlevel 1 (
    echo [LỖI] Cài đặt thư viện thất bại. Hãy kiểm tra kết nối mạng và thử lại.
    pause
    exit /b 1
)

echo [3/3] Đang khởi chạy ImageConverter Pro...
start "" ".venv_win\Scripts\pythonw.exe" main.py
if errorlevel 1 (
    .venv_win\Scripts\python.exe main.py
)
endlocal
