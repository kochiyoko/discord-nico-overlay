@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
if not exist "runtime\node.exe" (
  echo Bundled runtime is missing. Use npm run stop from a source checkout.
  pause
  exit /b 1
)
"runtime\node.exe" launcher.mjs stop
if errorlevel 1 pause
