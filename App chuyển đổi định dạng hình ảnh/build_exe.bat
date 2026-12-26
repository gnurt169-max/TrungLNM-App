@echo off
chcp 65001 >nul
setlocal EnableExtensions

REM Đóng gói ứng dụng thành 1 file .exe độc lập (mang sang máy Windows bất kỳ không cần cài Python)
cd /d "%~dp0"

set "PY_BIN="
set "PY_ARGS="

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
    echo [LỖI] Không tìm thấy Python 3.10+. Hãy chạy setup_and_run.bat trước hoặc cài Python từ python.org.
    pause
    exit /b 1
)

if not exist ".venv_win\Scripts\python.exe" (
    echo Đang tạo môi trường ảo cho Windows (.venv_win^)...
    "%PY_BIN%" %PY_ARGS% -m venv .venv_win
)

echo [1/2] Cài đặt thư viện ứng dụng và PyInstaller...
.venv_win\Scripts\python.exe -m pip install --upgrade pip >nul 2>&1
.venv_win\Scripts\pip.exe install -r requirements.txt pyinstaller
if errorlevel 1 (
    echo [LỖI] Cài đặt thư viện thất bại!
    pause
    exit /b 1
)

echo [2/2] Đang đóng gói ImageConverterPro.exe...
.venv_win\Scripts\pyinstaller.exe ^
    --noconfirm ^
    --clean ^
    --windowed ^
    --onefile ^
    --name "ImageConverterPro" ^
    --collect-all pillow_heif ^
    --hidden-import pillow_heif ^
    main.py

if errorlevel 1 (
    echo [LỖI] Đóng gói thất bại!
    pause
    exit /b 1
)

echo.
echo ============================================================
echo Đóng gói thành công! File .exe độc lập nằm tại:
echo   dist\ImageConverterPro.exe
echo Bạn có thể copy file này sang bất kỳ máy Windows nào để chạy ngay.
echo ============================================================
pause
endlocal
