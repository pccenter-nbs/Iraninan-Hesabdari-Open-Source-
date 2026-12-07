@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ============================================
echo   NeginHesab - Windows Installer Builder
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Please install Node.js 22+ from https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/4] Installing dependencies...
  call npm install
  if errorlevel 1 goto :fail
) else (
  echo [1/4] Dependencies already installed.
)

echo [2/4] Building frontend...
call npm run build
if errorlevel 1 goto :fail

echo [3/4] Building backend server...
call npm run build:server
if errorlevel 1 goto :fail

echo [4/4] Packaging Windows EXE installer...
call npx electron-builder --win --x64 --config electron-builder-win.yml
if errorlevel 1 goto :fail

echo.
echo [SUCCESS] Output files created inside the "release" folder!
if exist "release" start "" "release"
pause
exit /b 0

:fail
echo.
echo [FAILED] Build stopped due to an error.
pause
exit /b 1
