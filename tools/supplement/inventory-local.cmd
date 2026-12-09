@echo off
rem 読み取り専用の棚卸し（ワンクリック）。既存タイル/GLB/attrs は開かず、移動・上書き・送信しません。
rem   tools\supplement\inventory-local.cmd [root dir]    省略時 %%LOCALAPPDATA%%\LiveCity-3DTiles-Out-24
rem 結果は temp\inventory-summary.json（絶対パス・形状を含まない）。貼り付けてよいのはこのJSONのみ。
if not exist "%~dp0..\..\temp" mkdir "%~dp0..\..\temp"
if "%1"=="" (node "%~dp0inventory-local.mjs" --out "%~dp0..\..\temp\inventory-summary.json") else (node "%~dp0inventory-local.mjs" --root %1 --out "%~dp0..\..\temp\inventory-summary.json")
