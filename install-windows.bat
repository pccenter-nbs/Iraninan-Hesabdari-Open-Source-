@echo off
chcp 65001 >nul
setlocal EnableExtensions

echo ============================================
echo   NeginHesab - Windows Direct Installer
echo ============================================
echo.

set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"
set "DOWNLOADS_DIR=%USERPROFILE%\Downloads"
set "INSTALL_DIR=%LOCALAPPDATA%\Programs\NeginHesab"
set "TARGET_EXE=%INSTALL_DIR%\NeginHesab.exe"
set "FOUND_SETUP="
set "FOUND_EXE="

call :find_binaries
if defined FOUND_SETUP goto :run_setup
if defined FOUND_EXE goto :install_portable

if exist "%SCRIPT_DIR%\package.json" goto :build_and_install

echo [ERROR] NeginHesab executable was not found.
echo.
echo Please download "NeginHesab-1.0.0.exe" from the NeginHesab app
echo ^(Settings ^> Backup ^& Restore ^> Download Windows EXE^)
echo into this folder or your Downloads folder, then run this installer again.
echo.
pause
exit /b 1

:find_binaries
for %%D in ("%SCRIPT_DIR%" "%SCRIPT_DIR%\release" "%DOWNLOADS_DIR%") do (
  if exist "%%~D" (
    for %%F in ("%%~D\NeginHesab Setup*.exe") do (
      if exist "%%~F" set "FOUND_SETUP=%%~F"
    )
    for %%F in ("%%~D\NeginHesab-*.exe" "%%~D\NeginHesab.exe") do (
      if exist "%%~F" (
        echo %%~nxF | findstr /I "Setup uninstaller" >nul || set "FOUND_EXE=%%~F"
      )
    )
  )
)
goto :eof

:run_setup
echo [INFO] Found Windows Setup installer:
echo   %FOUND_SETUP%
echo Launching installer...
start "" "%FOUND_SETUP%"
exit /b 0

:build_and_install
echo [INFO] Project source detected. Building NeginHesab for Windows...
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Please install Node.js 22+ from https://nodejs.org
  pause
  exit /b 1
)
pushd "%SCRIPT_DIR%"
if not exist "node_modules" (
  echo [1/4] Installing dependencies...
  call npm install
  if errorlevel 1 goto :build_fail
)
echo [2/4] Building frontend...
call npm run build
if errorlevel 1 goto :build_fail
echo [3/4] Building backend server...
call npm run build:server
if errorlevel 1 goto :build_fail
echo [4/4] Packaging Windows application...
call npx electron-builder --win --x64 --config electron-builder-win.yml
if errorlevel 1 goto :build_fail
popd
call :find_binaries
if defined FOUND_SETUP goto :run_setup
if defined FOUND_EXE goto :install_portable
echo [ERROR] Build finished, but no EXE was found in release folder.
pause
exit /b 1

:build_fail
popd
echo.
echo [FAILED] Build stopped due to an error.
pause
exit /b 1

:install_portable
echo [1/4] Found application package:
echo   %FOUND_EXE%
echo.
echo [2/4] Installing to %INSTALL_DIR% ...
taskkill /IM "NeginHesab.exe" /F >nul 2>nul
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
copy /Y "%FOUND_EXE%" "%TARGET_EXE%" >nul
if errorlevel 1 (
  echo [ERROR] Could not copy application to %INSTALL_DIR%.
  pause
  exit /b 1
)

echo [3/4] Creating Desktop & Start Menu shortcuts and Windows app entry...
> "%INSTALL_DIR%\uninstall.bat" (
  echo @echo off
  echo taskkill /IM "NeginHesab.exe" /F ^>nul 2^>nul
  echo reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\NeginHesab" /f ^>nul 2^>nul
  echo powershell -NoProfile -ExecutionPolicy Bypass -Command "$d = Join-Path ([Environment]::GetFolderPath('Desktop')) 'NeginHesab.lnk'; if (Test-Path $d) { Remove-Item -Force $d }; $p = Join-Path ([Environment]::GetFolderPath('Programs')) 'NeginHesab'; if (Test-Path $p) { Remove-Item -Recurse -Force $p }"
  echo del /F /Q "%TARGET_EXE%" ^>nul 2^>nul
  echo echo NeginHesab has been uninstalled. User accounting data in AppData was preserved.
  echo pause
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desk = [Environment]::GetFolderPath('Desktop'); $s1 = $ws.CreateShortcut((Join-Path $desk 'NeginHesab.lnk')); $s1.TargetPath = $env:TARGET_EXE; $s1.WorkingDirectory = $env:INSTALL_DIR; $s1.Description = 'NeginHesab Store & Accounting'; $s1.Save(); $prog = Join-Path ([Environment]::GetFolderPath('Programs')) 'NeginHesab'; New-Item -ItemType Directory -Force -Path $prog | Out-Null; $s2 = $ws.CreateShortcut((Join-Path $prog 'NeginHesab.lnk')); $s2.TargetPath = $env:TARGET_EXE; $s2.WorkingDirectory = $env:INSTALL_DIR; $s2.Description = 'NeginHesab Store & Accounting'; $s2.Save(); $reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NeginHesab'; New-Item -Path $reg -Force | Out-Null; Set-ItemProperty -Path $reg -Name 'DisplayName' -Value 'NeginHesab'; Set-ItemProperty -Path $reg -Name 'Publisher' -Value 'NeginHesab'; Set-ItemProperty -Path $reg -Name 'DisplayVersion' -Value '1.0.0'; Set-ItemProperty -Path $reg -Name 'InstallLocation' -Value $env:INSTALL_DIR; Set-ItemProperty -Path $reg -Name 'DisplayIcon' -Value $env:TARGET_EXE; Set-ItemProperty -Path $reg -Name 'UninstallString' -Value ('cmd /c \"' + (Join-Path $env:INSTALL_DIR 'uninstall.bat') + '\"'); Set-ItemProperty -Path $reg -Name 'NoModify' -Value 1 -Type DWord; Set-ItemProperty -Path $reg -Name 'NoRepair' -Value 1 -Type DWord"

echo [4/4] Launching NeginHesab...
start "" "%TARGET_EXE%"
echo.
echo [SUCCESS] NeginHesab has been installed on Windows!
echo Desktop and Start Menu shortcuts were created.
timeout /t 3 >nul
exit /b 0
