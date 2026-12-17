@echo off
cd /d "%~dp0"
Echo Open http://127.0.0.1:8795/ in a browser on this PC. Press Ctrl+C here to stop.
where py >nul 2>nul
if %errorlevel% equ 0 (
  py -3 server.py
) else (
  python server.py
)
