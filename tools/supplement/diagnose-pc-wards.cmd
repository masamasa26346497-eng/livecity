@echo off
setlocal
rem ASCII only on purpose (cmd.exe misparses UTF-8 on non-UTF-8 code pages).
rem Read-only alignment diagnosis for Higashisumiyoshi, Hirano, Fukushima and Nishi (Sumiyoshi excluded). Usage: diagnose-pc-wards.cmd [out_json]
set "OUT=%~1"
if "%OUT%"=="" set "OUT=%TEMP%\pc-wards-alignment.json"
for %%I in ("%OUT%") do if not exist "%%~dpI" mkdir "%%~dpI"
node "%~dp0diagnose-pc-wards.mjs" --out "%OUT%"
if errorlevel 1 (
  echo diagnose-pc-wards failed with errorlevel %errorlevel% 1>&2
  exit /b %errorlevel%
)
endlocal
