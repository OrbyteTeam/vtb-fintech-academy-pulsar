"""HTTP smoke on an isolated synthetic database; does not touch the user's data."""
import http.cookiejar
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]


def main():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    with tempfile.TemporaryDirectory(prefix="navigator-smoke-") as tmp:
        env = {**os.environ, "NAV_DEMO_MODE": "1", "NAV_DATA_DIR": tmp}
        server = subprocess.Popen([sys.executable, "-m", "uvicorn", "navigator115.app:app", "--host", "127.0.0.1", "--port", str(port), "--no-access-log"], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        try:
            for _ in range(150):
                if server.poll() is not None:
                    raise RuntimeError(server.stderr.read().decode())
                try:
                    with urllib.request.urlopen(base + "/api/health", timeout=1) as response:
                        assert json.load(response)["status"] == "ok"
                    break
                except (OSError, urllib.error.URLError):
                    time.sleep(0.1)
            else:
                raise RuntimeError("Server startup timed out")

            def login(username, password):
                opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
                request = urllib.request.Request(base + "/api/login", data=json.dumps({"username": username, "password": password}).encode(), headers={"Content-Type": "application/json", "X-Requested-With": "Navigator115"})
                with opener.open(request) as response:
                    csrf = json.load(response)["csrf"]
                return opener, csrf

            def call(actor, path, method="GET", data=None, file=None):
                opener, csrf = actor
                headers = {"X-CSRF-Token": csrf}
                body = None
                if file:
                    boundary = "NavigatorSmokeBoundary2026"
                    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{file.name}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + file.read_bytes() + f"\r\n--{boundary}--\r\n".encode())
                    headers["Content-Type"] = "multipart/form-data; boundary=" + boundary
                elif data is not None:
                    body = json.dumps(data).encode()
                    headers["Content-Type"] = "application/json"
                elif method != "GET":
                    body = b""
                with opener.open(urllib.request.Request(base + path, data=body, headers=headers, method=method), timeout=40) as response:
                    return json.load(response)

            officer = login("officer", "DemoOfficer2026!")
            client = login("client", "DemoClient2026!")
            for path, marker in [("/", b"/static/app.js"), ("/static/app.js", b"function caseView"), ("/static/styles.css", b"body"), ("/legacy/", b"<html")]:
                with urllib.request.urlopen(base + path) as response:
                    assert marker.lower() in response.read().lower(), path
            case_id = call(officer, "/api/demo/case", "POST")["id"]
            route = "/api/cases/" + case_id
            call(officer, route + "/transition", "POST", {"status": "sent", "policy_ack": True})
            for name in ["contract-17.pdf", "act-november.docx"]:
                doc = call(client, route + "/documents", "POST", file=ROOT / "examples" / name)
                case = call(client, route)
                call(client, "/api/documents/" + doc["id"] + "/links", "POST", {"operation_id": case["operations"][0]["id"]})
            case = call(officer, route)
            assert case["analysis"]["ready_for_review"], case["analysis"]
            call(client, route + "/transition", "POST", {"status": "submitted"})
            call(officer, route + "/transition", "POST", {"status": "closed", "text": "Synthetic smoke review", "expected_revision": case["revision"]})
            assert call(officer, "/api/metrics")["closed"] == 1
            assert call(officer, "/api/metrics")["forecast"]["basis"] == "insufficient"
            print("HTTP smoke OK: login, static UI, draft, publication, PDF/DOCX, links, matrix, submit, close, metrics; no fabricated effect.")
        finally:
            server.terminate()
            try:
                server.communicate(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
                server.communicate()


if __name__ == "__main__":
    main()
