@echo off
rem ASCII only on purpose (cmd.exe misparses UTF-8). Double-click to start the private local Live City preview.
rem Runs only on 127.0.0.1. No admin rights, no OS settings changed, nothing uploaded.
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install the LTS version from https://nodejs.org/ and double-click again.
  pause
  exit /b 1
)
node "%~dp0tools\shared-city\start-private.mjs" %*
set "RC=%errorlevel%"
if not "%RC%"=="0" echo.& echo Failed with code %RC%. See the messages above. Re-running resumes from where it stopped.
pause
endlocal
