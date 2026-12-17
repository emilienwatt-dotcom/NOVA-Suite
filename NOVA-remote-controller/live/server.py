"""NOVA Remote: a read-only Windows dashboard bound to localhost."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import ctypes
from ctypes import wintypes
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
from threading import Lock
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parent
MAX_RESPONSE = 1_000_000
CACHE_SECONDS = 2.5
SITE_SERVICES = (
    ("village", "NOVA AI Village", 8000, "/health", "NOVA is running"),
    ("from_zero", "NOVA From Zero", 5000, "/", "<title>NOVA Control Centre</title>"),
    ("society", "NOVA Society", 8765, "/", "<title>NOVA Society / AURELIS</title>"),
    ("aiciv", "AICiv", 8767, "/health", '"AICiv"'),
)
MIMES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/favicon.svg": ("favicon.svg", "image/svg+xml"),
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


HTTP = build_opener(ProxyHandler({}), NoRedirect())


def read_local(port, path):
    with HTTP.open(f"http://127.0.0.1:{port}{path}", timeout=1.25) as response:
        return response.read(MAX_RESPONSE)


def probe_service(entry):
    id, name, port, path, expected = entry
    state = "offline"
    detail = "Not responding on this PC."
    try:
        data = read_local(port, path)
        state = "online" if expected.encode() in data else "error"
        detail = ("Responding" if state == "online"
                  else "Something else responded on this port.")
    except HTTPError:
        state, detail = "error", "Local service returned an error."
    except OSError:
        pass
    return {"id": id, "name": name, "url": f"http://127.0.0.1:{port}/",
            "state": state, "detail": detail}


def read_models(path):
    models = json.loads(read_local(11434, path)).get("models")
    if not isinstance(models, list):
        raise ValueError("Unexpected Ollama response.")
    valid = []
    for model in models[:500]:
        if not isinstance(model, dict):
            continue
        name = model.get("name", model.get("model"))
        if not isinstance(name, str) or not name or len(name) > 160:
            continue
        item = {"name": name}
        for key, label in (("size", "size_bytes"), ("size_vram", "vram_bytes")):
            size = model.get(key)
            if isinstance(size, int) and not isinstance(size, bool) and size >= 0:
                item[label] = size
        valid.append(item)
    return sorted(valid, key=lambda item: item["name"].casefold())


def probe_ollama():
    service = {"id": "ollama", "name": "Ollama", "url": "http://127.0.0.1:11434/",
               "state": "offline", "detail": "Not responding on this PC."}
    values = {"online": False, "installed": [], "loaded": [], "loaded_available": False}
    try:
        values["installed"] = read_models("/api/tags")
        values["online"] = True
        service.update(state="online", detail="Responding")
    except (HTTPError, ValueError, TypeError, AttributeError):
        service.update(state="error", detail="Could not read the local model list.")
    except OSError:
        pass
    if values["online"]:
        try:
            values["loaded"] = read_models("/api/ps")
            values["loaded_available"] = True
        except (OSError, ValueError, TypeError, AttributeError):
            service["detail"] = "Responding; loaded models are unavailable."
    return service, values


class MemoryInfo(ctypes.Structure):
    _fields_ = [("length", wintypes.DWORD), ("load", wintypes.DWORD)] + [
        (key, ctypes.c_uint64) for key in (
            "total_physical", "available_physical", "total_page_file",
            "available_page_file", "total_virtual", "available_virtual", "available_extended_virtual"
        )
    ]


class WindowsMetrics:
    def __init__(self):
        if os.name != "nt":
            raise RuntimeError("NOVA Remote reads Windows system data and must run on Windows.")
        self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        self.kernel.GetSystemTimes.argtypes = [ctypes.POINTER(wintypes.FILETIME)] * 3
        self.kernel.GetSystemTimes.restype = wintypes.BOOL
        self.kernel.GlobalMemoryStatusEx.argtypes = [ctypes.POINTER(MemoryInfo)]
        self.kernel.GlobalMemoryStatusEx.restype = wintypes.BOOL
        self.kernel.GetTickCount64.argtypes = []
        self.kernel.GetTickCount64.restype = ctypes.c_uint64
        self.kernel.GetLogicalDrives.argtypes = []
        self.kernel.GetLogicalDrives.restype = wintypes.DWORD
        self.kernel.GetDriveTypeW.argtypes = [wintypes.LPCWSTR]
        self.kernel.GetDriveTypeW.restype = wintypes.UINT
        self.previous = self.cpu_times()

    def cpu_times(self):
        values = (wintypes.FILETIME(), wintypes.FILETIME(), wintypes.FILETIME())
        if not self.kernel.GetSystemTimes(*(ctypes.byref(v) for v in values)):
            return None
        return tuple((v.dwHighDateTime << 32) | v.dwLowDateTime for v in values)

    def read(self):
        current = self.cpu_times()
        cpu = None
        if self.previous and current:
            idle, kernel, user = (now - before for now, before in zip(current, self.previous))
            if kernel + user > 0:
                cpu = round(max(0, min(100, 100 * (1 - idle / (kernel + user)))), 1)
        self.previous = current
        info = MemoryInfo(length=ctypes.sizeof(MemoryInfo))
        memory = None
        if self.kernel.GlobalMemoryStatusEx(ctypes.byref(info)):
            memory = sizes(info.total_physical, info.total_physical - info.available_physical)
        drives = []
        mask = self.kernel.GetLogicalDrives()
        for i in range(26):
            if not mask & (1 << i):
                continue
            root = chr(65+i) + ":\\"  # Ask only about fixed local volumes, never network drives.
            if self.kernel.GetDriveTypeW(root) != 3:
                continue
            try:
                usage = shutil.disk_usage(root)
                drives.append({"name": root[:2], **sizes(usage.total, usage.used)})
            except OSError:
                pass
        return cpu, memory, drives, self.kernel.GetTickCount64() // 1000


def sizes(total, used):
    return {"used_bytes": used, "total_bytes": total, "percent": round(100*used/total, 1) if total else None}


def remote_desktop_host():
    # Read only Windows service state; never open Chrome profiles or credentials.
    status = {"provider": "Chrome Remote Desktop", "state": "unknown"}
    try:
        api = ctypes.WinDLL("advapi32", use_last_error=True)
        api.OpenSCManagerW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD]
        api.OpenSCManagerW.restype = wintypes.HANDLE
        api.OpenServiceW.argtypes = [wintypes.HANDLE, wintypes.LPCWSTR, wintypes.DWORD]
        api.OpenServiceW.restype = wintypes.HANDLE
        api.QueryServiceStatus.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        api.QueryServiceStatus.restype = wintypes.BOOL
        api.CloseServiceHandle.argtypes = [wintypes.HANDLE]
        api.CloseServiceHandle.restype = wintypes.BOOL
        manager = api.OpenSCManagerW(None, None, 1)
        if not manager:
            return status
        try:
            host = api.OpenServiceW(manager, "chromoting", 4)
            if not host:
                if ctypes.get_last_error() == 1060:
                    status["state"] = "not_installed"
                return status
            try:
                fields = (wintypes.DWORD * 7)()
                if api.QueryServiceStatus(host, fields):
                    status["state"] = {1:"stopped", 2:"starting", 3:"stopping", 4:"running", 7:"paused"}.get(fields[1], "unknown")
            finally:
                api.CloseServiceHandle(host)
        finally:
            api.CloseServiceHandle(manager)
    except (AttributeError, OSError):
        pass
    return status


class Dashboard:
    def __init__(self):
        self.metrics = WindowsMetrics()
        self.pool = ThreadPoolExecutor(max_workers=5, thread_name_prefix="nova-remote-health")
        self.lock = Lock()
        self.last = None
        self.updated = None

    def snapshot(self):
        with self.lock:
            now = time.monotonic()
            if self.last is not None and now-self.updated < CACHE_SECONDS:
                return self.last
            health = [self.pool.submit(probe_service, item) for item in SITE_SERVICES]
            model_health = self.pool.submit(probe_ollama)
            cpu, memory, storage, uptime = self.metrics.read()
            service, ollama = model_health.result()
            all_services = [future.result() for future in health] + [service]
            primary = os.environ.get("SystemDrive", "C:").upper()
            disk = next((drive for drive in storage if drive["name"] == primary), storage[0] if storage else None)
            sampled_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
            data = {"host": "This PC", "platform": "Windows",
                    "sampled_at": sampled_at, "updated_at": sampled_at, "uptime_seconds": uptime,
                    "cpu": {"percent": cpu}, "cpu_percent": cpu, "memory": memory, "ram": memory,
                    "storage": storage, "disk": disk, "services": all_services,
                    "service_status": {row["id"]:row["state"] == "online" for row in all_services},
                    "ollama": ollama, "remote_desktop": remote_desktop_host()}
            self.last, self.updated = data, time.monotonic()
            return data


class Handler(BaseHTTPRequestHandler):
    server_version = "NOVARemote"
    sys_version = ""

    def log_message(self, *_):
        pass  # Do not log paths or details from requests.

    def local(self):
        port = self.server.server_port
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origins = {"http://" + host for host in hosts}
        return (self.headers.get("Host", "").lower() in hosts
                and self.headers.get("Origin") in (origins | {None})
                and self.headers.get("Sec-Fetch-Site") != "cross-site")

    def emit(self, code, payload, mime):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(payload)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def json(self, code, data):
        self.emit(code, json.dumps(data, separators=(",", ":"), allow_nan=False).encode("utf-8"),
                  "application/json; charset=utf-8")

    def serve(self):
        if not self.local():
            return self.json(403, {"error":"This dashboard is available only on this PC."})
        try:
            parts = urlsplit(self.path)
        except ValueError:
            return self.json(400, {"error":"Invalid request."})
        if parts.scheme or parts.netloc:
            return self.json(400, {"error":"Invalid request."})
        path = parts.path
        if path == "/api/health":
            return self.json(200, {"app":"nova-remote", "status":"ok"})
        if path == "/api/status":
            try:
                return self.json(200, self.server.dashboard.snapshot())
            except (OSError, ValueError, TypeError):
                return self.json(503, {"error":"Windows metrics could not be read."})
        item = MIMES.get(path)
        if not item:
            return self.json(404, {"error":"Not found."})
        p = ROOT / item[0]
        if p.is_symlink() or p.resolve().parent != ROOT or not p.is_file():
            return self.json(404, {"error":"Not found."})
        try:
            return self.emit(200, p.read_bytes(), item[1])
        except OSError:
            return self.json(404, {"error":"Not found."})

    do_GET = do_HEAD = serve

    def do_POST(self):
        self.json(405 if self.local() else 403, {"error":"This dashboard is read-only."})


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--port", type=int, default=8795)
    args = p.parse_args()
    dashboard = Dashboard()
    try:
        with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
            server.dashboard = dashboard
            print(f"NOVA Remote: http://127.0.0.1:{server.server_port}/", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
    finally:
        dashboard.pool.shutdown(wait=True, cancel_futures=True)


if __name__ == "__main__":
    main()
