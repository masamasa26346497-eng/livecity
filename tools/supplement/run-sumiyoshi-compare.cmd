@echo off
rem Windows 1コマンド入口（住吉 評価bbox 400m）。使い方:
rem   tools\supplement\run-sumiyoshi-compare.cmd <PR74 checkout dir> <Overture release> [--dry-run]
rem --dry-run は取得せず、必要メッシュ・件数・サイズの事前点検だけ表示。出力は temp\ 配下（Git追跡外）。
node "%~dp0run-local-compare.mjs" --eval-bbox 135.4928,34.6047,135.4972,34.6083 --pr74-root %1 --fetch-candidates --candidates-source-version %2 %3
