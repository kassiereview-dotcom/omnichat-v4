@echo off
chcp 65001 >nul
title Dong goi OmniChat All-in-One thanh 1 file .EXE
cd /d "%~dp0"

if not exist "node_modules\electron" (
  call npm install --ignore-scripts=false
)
call npm install-scripts approve electron >nul 2>nul
node scripts\ensure-electron.js
if errorlevel 1 (
  echo [LOI] Khong tai duoc Electron de dong goi.
  pause
  exit /b 1
)

echo Dang dong goi thanh 1 file cai dat Windows .EXE duy nhat...
call npm run build:win
echo Hoan tat! Xem file .exe trong thu muc dist\
pause
