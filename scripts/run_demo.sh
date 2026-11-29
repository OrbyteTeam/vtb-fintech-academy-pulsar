#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
export NAV_DEMO_MODE=1
export NAV_DATA_DIR="${NAV_DATA_DIR:-./var}"
exec python -m uvicorn navigator115.app:app --host 127.0.0.1 --port 8000 --no-access-log
