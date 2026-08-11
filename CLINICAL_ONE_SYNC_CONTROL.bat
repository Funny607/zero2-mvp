@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"
title ZERO2 Clinical One Sync Control

where pwsh.exe >nul 2>nul
if errorlevel 1 (
  echo [ERROR] PowerShell 7 was not found. Install PowerShell 7 and try again.
  pause
  exit /b 2
)

where docker.exe >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Docker Desktop was not found. Start or install Docker Desktop first.
  pause
  exit /b 2
)

echo.
echo ZERO2 Clinical One synchronization control
echo -------------------------------------------
echo [1] Enable all-subject TEST sync capability
echo     Enables manual Full, Incremental and Reprocess.
echo     Does not start a run or enable the automatic schedule.
echo.
echo [2] Disable synchronization
echo     Restores fail-closed and disables the durable schedule.
echo     Existing data and credential files are retained.
echo.
echo [Q] Exit
echo.
choice /c 12Q /n /m "Select 1, 2 or Q: "

if errorlevel 3 exit /b 0
if errorlevel 2 goto disable_sync

:enable_sync
pwsh.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\enable-clinical-one-all-subject-test-sync.ps1"
set "ZERO2_EXIT_CODE=%ERRORLEVEL%"
if not "%ZERO2_EXIT_CODE%"=="0" echo [ERROR] Clinical One sync was not enabled.
if "%ZERO2_EXIT_CODE%"=="0" echo [OK] Clinical One sync capability is enabled.
pause
exit /b %ZERO2_EXIT_CODE%

:disable_sync
pwsh.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\disable-clinical-one-sync.ps1"
set "ZERO2_EXIT_CODE=%ERRORLEVEL%"
if not "%ZERO2_EXIT_CODE%"=="0" echo [ERROR] The disable operation did not complete successfully.
if "%ZERO2_EXIT_CODE%"=="0" echo [OK] Clinical One sync is fail-closed.
pause
exit /b %ZERO2_EXIT_CODE%
