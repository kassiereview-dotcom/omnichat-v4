@echo off
chcp 65001 >nul
title OmniChat v4.0 — Tu dong cai dat & Khoi dong
cd /d "%~dp0"

echo ==============================================================
echo   OMNICHAT v4.0 — TU DONG KIEM TRA & CAI DAT MOI THU CAN THIET
echo ==============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [1/4] Chua co Node.js. Dang tu dong tai va cai dat Node.js LTS qua winget...
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  if errorlevel 1 (
    echo [LOI] Khong tu cai duoc Node.js. Dang mo trang tai chinh thuc...
    start "" https://nodejs.org/
    pause
    exit /b 1
  )
  echo Da cai xong Node.js! Hay DONG cua so nay va nhap dup lai OmniChat.bat de tiep tuc.
  pause
  exit /b 0
)

if not exist "node_modules\electron" (
  echo [2/4] Dang tu dong tai Electron cho giao dien Windows Desktop...
  call npm install --ignore-scripts=false
)

echo [3/4] Dang kiem tra va tu sua file chay electron.exe...
call npm install-scripts approve electron >nul 2>nul
node scripts\ensure-electron.js
if errorlevel 1 (
  echo.
  echo [DU PHONG] Dang khoi chay may chu va mo cua so App Windows qua Edge...
  start "OmniChat Server" cmd /k "cd /d "%~dp0" && node core/embeddedServer.js"
  timeout /t 2 /nobreak >nul
  start "" msedge --app=http://localhost:3000
  exit /b 0
)

echo [4/4] Dang mo giao dien OmniChat v4.0...
call npm start
if errorlevel 1 pause
