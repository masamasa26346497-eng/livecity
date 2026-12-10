@echo off
setlocal
rem ASCII only on purpose: cmd.exe misparses UTF-8 in .cmd files on non-UTF-8 code pages.
rem Usage: inventory-local.cmd [root_dir] [out_json]
rem Default root: %LOCALAPPDATA%\LiveCity-3DTiles-Out-24 (read-only scan)
rem Default out : %TEMP%\inventory-summary.json
set "OUT=%~2"
if "%OUT%"=="" set "OUT=%TEMP%\inventory-summary.json"
for %%I in ("%OUT%") do if not exist "%%~dpI" mkdir "%%~dpI"
if "%~1"=="" (
  node "%~dp0inventory-local.mjs" --out "%OUT%"
) else (
  node "%~dp0inventory-local.mjs" --root "%~1" --out "%OUT%"
)
if errorlevel 1 (
  echo inventory-local failed with errorlevel %errorlevel% 1>&2
  exit /b %errorlevel%
)
echo wrote "%OUT%"
endlocal
