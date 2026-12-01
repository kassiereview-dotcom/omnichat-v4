@echo off
chcp 65001 >nul
title Cai dat & Dong goi ung dung OmniChat cho Windows
cd /d "%~dp0"

echo ====================================================================
echo   OMNICHAT — TU DONG TAI, DONG GOI VA CAI DAT THANH UNG DUNG WINDOWS
echo ====================================================================
echo.

:: Buoc 1: Kiem tra va tu cai Node.js neu chua co
where node >nul 2>nul
if errorlevel 1 (
  echo [1/5] Chua co Node.js. Dang tu dong tai va cai Node.js LTS...
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  if errorlevel 1 (
    echo [LOI] Khong tu cai duoc Node.js. Dang mo trang tai chinh thuc...
    start "" https://nodejs.org/
    pause
    exit /b 1
  )
  echo Da cai xong Node.js! Hay DONG cua so nay va nhap dup lai Cai-Dat-OmniChat.bat.
  pause
  exit /b 0
)

:: Buoc 2: Cai dat Electron & cong cu dong goi electron-builder
echo [2/5] Dang tai thu vien Electron va cong cu dong goi...
call npm install --ignore-scripts=false
if errorlevel 1 (
  echo [LOI] Khong tai duoc goi npm. Hay kiem tra ket noi mang.
  pause
  exit /b 1
)

:: Buoc 3: Cap quyen va kiem tra file chay electron.exe (tranh loi Node 26)
echo [3/5] Dang kiem tra file chay electron.exe...
call npm install-scripts approve electron >nul 2>nul
node scripts\ensure-electron.js
if errorlevel 1 (
  echo [LOI] Khong tai duoc electron.exe nen chua the dong goi file .EXE.
  pause
  exit /b 1
)

:: Buoc 4: Tu dong dong goi thanh file cai dat Windows (.EXE)
echo [4/5] Dang dong goi thanh ung dung Windows (OmniChat Setup.exe)...
set CSC_IDENTITY_AUTO_DISCOVERY=false
call npx electron-builder --win nsis
if errorlevel 1 (
  echo.
  echo [LOI] Dong goi that bai. Kiem tra thong bao loi o tren.
  pause
  exit /b 1
)

:: Buoc 5: Tu dong mo trinh cai dat OmniChat Setup.exe (tao shortcut ngoai Desktop)
echo.
echo [5/5] Dong goi thanh cong! Dang tu dong mo trinh cai dat OmniChat...
for %%f in ("dist\*Setup*.exe") do (
  echo Dang chay: %%f
  start "" "%%f"
  goto :done
)

echo Khong tim thay file Setup trong thu muc dist\. Dang mo thu muc dist\...
explorer "dist"

:done
echo.
echo ====================================================================
echo   HOAN TAT! Lam theo man hinh cai dat (Next -> Install) de dua
echo   bieu tuong OmniChat ra ngoai Desktop Windows nhu Zalo!
echo ====================================================================
pause
