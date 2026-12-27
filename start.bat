@echo off
chcp 65001 >nul
title Canvas Studio - 本地开发服务器
cd /d "%~dp0"

echo ============================================
echo   Canvas Studio - 一键启动本地开发服务器
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 18 或更高版本。
    echo        下载地址：https://nodejs.org/
echo.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [准备] 未找到依赖目录，正在执行 npm install（首次运行需要几分钟）...
echo.
    call npm install
    if errorlevel 1 (
        echo.
        echo [错误] 依赖安装失败，请检查网络连接后重试。
        pause
        exit /b 1
    )
echo.
)

echo [启动] 正在启动开发服务器，浏览器将自动打开 http://localhost:5173
echo [提示] 关闭本窗口或按 Ctrl+C 即可停止服务器。
echo [可选] 需要局域网其他设备访问时，用 start.bat --host 启动。
echo.

set "VITE_ARGS=--open"
if /i "%~1"=="--host" set "VITE_ARGS=--open --host 0.0.0.0"

call npm run dev -- %VITE_ARGS%

echo.
echo [已停止] 开发服务器已退出。
pause
