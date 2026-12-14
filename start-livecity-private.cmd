@echo off
rem ASCII only on purpose (cmd.exe misparses UTF-8). Double-click to start the private local Live City preview.
rem Runs only on 127.0.0.1. No admin rights, no OS settings changed, nothing uploaded.
rem Everything is logged to logs\ next to this file. If anything fails, logs\LAST-ERROR.txt opens in Notepad:
rem send ONE photo/screenshot of that window or file and nothing else is needed.
setlocal EnableExtensions
title Live City private preview
cd /d "%~dp0"
if not exist logs mkdir logs
if exist logs\LAST-ERROR.txt del logs\LAST-ERROR.txt
echo [launcher] %date% %time% > logs\launcher.log
set "HERE=%~dp0"
echo [launcher] folder: "%HERE%" >> logs\launcher.log
echo [launcher] ver: >> logs\launcher.log
ver >> logs\launcher.log 2>&1
echo "%HERE%" | findstr /i /c:".zip" >nul && echo. && echo This file is being run from INSIDE the ZIP. Close this window, right-click the ZIP, choose "Extract All", then double-click this file in the extracted folder. && pause && exit /b 1
if not exist tools\shared-city\start-private.mjs for /d %%D in ("%~dp0*") do if exist "%%~D\tools\shared-city\start-private.mjs" echo Found the program in a sub-folder, starting it from there... && call "%%~D\start-livecity-private.cmd" %* && exit /b 0
if not exist tools\shared-city\start-private.mjs echo. && echo tools\shared-city\start-private.mjs was not found next to this file. && echo Extract the whole ZIP (do not move this file alone) and double-click again. && echo [launcher] start-private.mjs missing >> logs\launcher.log && pause && exit /b 1
where node >> logs\launcher.log 2>&1 || (echo. & echo Node.js was not found. Install the LTS version from https://nodejs.org/ and double-click again. & echo [launcher] node missing >> logs\launcher.log & pause & exit /b 1)
node tools\shared-city\start-private.mjs %* 2>> logs\launcher.log
set "RC=%errorlevel%"
echo [launcher] node exit code %RC% >> logs\launcher.log
if "%RC%"=="0" pause
if "%RC%"=="0" exit /b 0
echo.
echo ===== FAILED (code %RC%) =====
if exist logs\LAST-ERROR.txt type logs\LAST-ERROR.txt
if not exist logs\LAST-ERROR.txt type logs\launcher.log
echo.
echo Logs are in the "logs" folder next to this file (nothing is uploaded). Please send one photo of this window.
if exist logs\LAST-ERROR.txt start "" notepad logs\LAST-ERROR.txt
if not exist logs\LAST-ERROR.txt start "" notepad logs\launcher.log
pause
endlocal
