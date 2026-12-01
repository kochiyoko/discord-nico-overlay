@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
if not exist "runtime\node.exe" (
  echo Bundled runtime is missing. Download and extract the Windows ZIP from Releases.
  pause
  exit /b 1
)
"runtime\node.exe" launcher.mjs start
if errorlevel 1 pause
