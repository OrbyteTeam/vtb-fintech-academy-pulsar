@echo off
cd /d "%~dp0\.."
set NAV_DEMO_MODE=1
if not defined NAV_DATA_DIR set NAV_DATA_DIR=./var
python -m uvicorn navigator115.app:app --host 127.0.0.1 --port 8000 --no-access-log
