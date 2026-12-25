@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Burgeria 汉堡工坊

rem ---------- 已经开着就不再重复启动 ----------
netstat -ano | findstr /C:":5173" | findstr /C:"LISTENING" >nul
if not errorlevel 1 (
  echo.
  echo   游戏服务已经在运行，直接打开浏览器...
  start "" http://localhost:5173
  ping -n 2 127.0.0.1 >nul
  exit /b
)

echo.
echo   ==========================================
echo      Burgeria 汉堡工坊  正在启动
echo   ==========================================
echo.

if not exist "node_modules\ws\package.json" (
  echo   首次运行，正在安装联机组件...
  echo.
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo   安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

rem 等服务器监听成功再开浏览器，避免看到空白错误页
start "" /min cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:5173"

call npm start

echo.
echo   服务已停止，按任意键关闭窗口。
pause >nul
