@echo off
rem ASCII only. Opens the most recent logs of the private preview launcher in Notepad (nothing is uploaded).
cd /d "%~dp0"
if exist logs\LAST-ERROR.txt start "" notepad logs\LAST-ERROR.txt
if exist logs\start-private-last.log start "" notepad logs\start-private-last.log
if exist logs\launcher.log start "" notepad logs\launcher.log
if not exist logs\launcher.log echo No logs yet. Double-click start-livecity-private.cmd first.
pause
