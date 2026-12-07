@echo off
rem 住吉 非公開ローカル重ね表示（1コマンド）。使い方:
rem   tools\supplement\run-sumiyoshi-local-map.cmd <PR74 checkout dir> [Overture release]
rem 照合・元GML再照合 → 残った候補だけを temp\local-map\ に書出し → http://127.0.0.1:8765/ で表示（localhost限定・非公開）。
rem 必要: Node 20+, uv(uvx), PR74 checkout。生成物は Git追跡外。
set REL=%2
if "%REL%"=="" set REL=2026-11-18.0
node "%~dp0run-sumiyoshi-local-map.mjs" --pr74-root %1 --release %REL%
