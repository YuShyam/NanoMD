@echo off
chcp 65001 >nul
setlocal
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
set "CARGO_TARGET_DIR=%LOCALAPPDATA%\NanoMD_BuildTarget"

echo [NanoMD] 編譯暫存目錄設為 %CARGO_TARGET_DIR%（避免在專案目錄產生大量中繼檔）
cd /d "%~dp0src-tauri"

echo [NanoMD] 1/2 執行 Rust 單元測試...
cargo test
if errorlevel 1 (
    echo [NanoMD] 單元測試失敗，已中止編譯。
    exit /b 1
)

echo [NanoMD] 2/2 編譯 Release 單一可攜執行檔...
cargo build --release
if errorlevel 1 (
    echo [NanoMD] 編譯失敗，請檢查上方錯誤訊息。
    exit /b 1
)

if not exist "%~dp0release" mkdir "%~dp0release"
copy /y "%CARGO_TARGET_DIR%\release\nanomd.exe" "%~dp0release\NanoMD.exe" >nul
echo [NanoMD] 編譯完成！輸出路徑：%~dp0release\NanoMD.exe
endlocal
