"""Start the local NOVA apps from one terminal; Ctrl+C stops this run's apps."""
import argparse
import ctypes
import re
import tempfile
import os
import signal
import socket
import subprocess
import time
import webbrowser
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler

VILLAGE = Path(__file__).resolve().parent
ZERO = VILLAGE.with_name("NOVA-From-Zero")
SOCIETY = VILLAGE.with_name("AURELIS-Society")
CITY = VILLAGE.with_name("NOVA-City") / "NOVA-Society-v4"
AICIV = VILLAGE.with_name("AICiv-NOVA")
TOOLS = AICIV / ".local-tools"
WILDERNESS = VILLAGE.with_name("Little-Block-Wilderness-Enhanced") / "little-block-wilderness-terra-main"
VPY = VILLAGE / ".venv" / "Scripts" / "python.exe"
ZPY = ZERO / ".venv" / "Scripts" / "python.exe"
LOCAL_HTTP = build_opener(ProxyHandler({}))


@dataclass(frozen=True)
class Service:
    name: str
    port: int
    cwd: Path
    title: str
    command: tuple
    optional_files: tuple = ()
    stop_path: str = ""

    @property
    def url(self):
        return f"http://127.0.0.1:{self.port}/"


# Convert the Windows group Ctrl+Break signal to normal Python Ctrl+C behavior.
# Uvicorn registers its own graceful Ctrl+Break handler.
PY_SCRIPT = (
    "import runpy,signal,sys\n"
    "signal.signal(signal.SIGBREAK,signal.default_int_handler)\n"
    "sys.argv=sys.argv[1:]\n"
    "try: runpy.run_path(sys.argv[0],run_name='__main__')\n"
    "except KeyboardInterrupt: pass"
)
HTTP_SERVER = (
    "import runpy,signal\n"
    "signal.signal(signal.SIGBREAK,signal.default_int_handler)\n"
    "try: runpy.run_module('http.server',run_name='__main__')\n"
    "except KeyboardInterrupt: pass"
)
SERVICES = (
    Service("NOVA AI Village", 8000, VILLAGE, "NOVA AI Village",
            (VPY, "-B", "-m", "uvicorn", "backend.main:app",
             "--host", "127.0.0.1", "--port", "8000")),
    Service("NOVA AI (From Zero)", 5000, ZERO, "NOVA Control Centre",
            (ZPY, "-B", "-c", PY_SCRIPT, "main.py")),
    Service("NOVA Society", 8765, SOCIETY, "NOVA Society / AURELIS",
            (VPY, "-B", "-c", PY_SCRIPT, "server.py")),
    Service("AICiv world", 8768, AICIV / "server", "AICiv - World Viewer",
            (TOOLS / "aiciv.exe", "-addr", "127.0.0.1:8768", "-no-auto-agents",
             "-save", TOOLS / "world.json"),
            (TOOLS / "aiciv.exe", AICIV / "viewer" / "dist" / "index.html")),
    Service("AICiv controller", 8767, AICIV, "AICiv | Nova Society",
            (VPY, "-B", "-c", PY_SCRIPT, "nova-aiciv.py"),
            (AICIV / "nova-aiciv.py", TOOLS / "aiciv.exe", AICIV / "viewer" / "dist" / "index.html"),
            "/stop"),
    Service("Little Block Wilderness", 8782, WILDERNESS, "Little Block Wilderness",
            (VPY, "-B", "-c", HTTP_SERVER,
             "8782", "--bind", "127.0.0.1"),
            (WILDERNESS / "index.html", WILDERNESS / "game.js")),
    Service("NOVA City", 8796, CITY, "NOVA City | Founding City",
            (VPY, "-B", "-c", PY_SCRIPT, "server.py"),
            (CITY / "server.py", CITY / "index.html")),
)


def ready(service):
    try:
        with LOCAL_HTTP.open(service.url, timeout=1) as response:
            page = response.read(8192)
            if service.title == "AICiv - World Viewer":
                page = page.replace("AICiv \N{EM DASH} World Viewer".encode(),
                                    b"AICiv - World Viewer", 1)
            return f"<title>{service.title}</title>".encode() in page
    except OSError:
        return False


def has_listener(port):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.5):
            return True
    except OSError:
        return False


def stop_agent_turns(service):
    try:
        request = Request(service.url.rstrip("/") + service.stop_path, data=b"{}",
                          headers={"Content-Type": "application/json",
                                   "Origin": service.url.rstrip("/")}, method="POST")
        with LOCAL_HTTP.open(request, timeout=6):
            pass
    except OSError as exc:
        print(f"Could not ask {service.name} to stop its villagers: {exc}", flush=True)


def stop_owned(children):
    for service, child in reversed(children):
        if child.poll() is not None:
            continue
        if service.stop_path and ready(service):
            stop_agent_turns(service)
        try:
            child.send_signal(signal.CTRL_BREAK_EVENT)
            child.wait(timeout=300 if service.name == "NOVA AI Village" else 10)
        except (OSError, subprocess.TimeoutExpired):
            if child.poll() is None:
                print(f"{service.name} did not exit gracefully. Stopping its process tree.", flush=True)
                # Target only a still-running process started by this invocation.
                taskkill = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "taskkill.exe"
                subprocess.run([str(taskkill), "/PID", str(child.pid), "/T", "/F"],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                               timeout=8, check=False)
                child.wait(timeout=5)


@contextmanager
def running_apps(services):
    children = []
    try:
        for service in services:
            if ready(service):
                print(f"{service.name} is already running at {service.url} (left alone).", flush=True)
                continue
            if has_listener(service.port):
                raise RuntimeError(f"Port {service.port} is occupied by a different or unready service. Nothing on that port was stopped.")
            if service.optional_files and any(not f.is_file() for f in service.optional_files):
                print(f"{service.name} skipped: its local files are incomplete.", flush=True)
                continue
            if not service.cwd.is_dir() or not Path(service.command[0]).is_file():
                raise RuntimeError(f"Files needed to start {service.name} are missing: {service.command[0]}")
            child = subprocess.Popen([str(arg) for arg in service.command], cwd=service.cwd,
                                     creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)
            children.append((service, child))
            deadline = time.monotonic() + 60
            while True:
                if child.poll() is not None:
                    raise RuntimeError(f"{service.name} could not start. See the output above.")
                if ready(service):
                    print(f"{service.name} is ready at {service.url}", flush=True)
                    break
                if time.monotonic() >= deadline:
                    raise RuntimeError(f"{service.name} did not respond at {service.url}.")
                time.sleep(0.25)
        yield children
    finally:
        if children:
            print("Stopping the NOVA services started in this terminal...", flush=True)
            stop_owned(children)



def control_root():
    return Path(os.environ.get("LOCALAPPDATA", tempfile.gettempdir())) / "NOVA" / "LauncherControl"


@contextmanager
def stop_mailbox(kind="nova"):
    root = control_root()
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=f"{kind}-{os.getpid()}-", dir=root) as folder:
        yield Path(folder) / "stop"


def launcher_running(pid):
    # Query state only. Never terminate or send a signal to a process from its PID.
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = [ctypes.c_ulong, ctypes.c_int, ctypes.c_ulong]
    kernel.OpenProcess.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel.GetExitCodeProcess.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_ulong)]
    kernel.GetExitCodeProcess.restype = ctypes.c_int
    handle = kernel.OpenProcess(0x1000, 0, pid)
    if not handle:
        return False
    try:
        code = ctypes.c_ulong()
        return bool(kernel.GetExitCodeProcess(handle, ctypes.byref(code))) and code.value == 259
    finally:
        kernel.CloseHandle(handle)


def request_stop(kind="nova"):
    sent = 0
    for folder in control_root().glob(f"{kind}-*-*"):
        match = re.fullmatch(rf"{kind}-([0-9]{{1,10}})-[a-zA-Z0-9_-]+", folder.name)
        if not match or folder.is_symlink() or not folder.is_dir():
            continue
        pid = int(match[1])
        if pid >= 2**32 or not launcher_running(pid):
            continue
        try:
            (folder / "stop").touch(exist_ok=True)
            sent += 1
        except FileNotFoundError:
            continue
    return sent




def ollama_ready():
    try:
        with LOCAL_HTTP.open("http://127.0.0.1:11434/api/version", timeout=1) as response:
            return response.status == 200
    except OSError:
        return False


def run_managed_ollama():
    if ollama_ready():
        print("Ollama is already running; leaving the existing instance alone.", flush=True)
        return
    exe = Path(os.environ["LOCALAPPDATA"]) / "Programs" / "Ollama" / "ollama.exe"
    if not exe.is_file():
        raise RuntimeError("Ollama is not installed at its expected location.")
    if has_listener(11434):
        raise RuntimeError("Port 11434 is in use; no process was stopped.")
    env = dict(os.environ, OLLAMA_HOST="127.0.0.1:11434")
    with stop_mailbox("ollama") as stop_file:
        child = subprocess.Popen([str(exe), "serve"], env=env,
                                 creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)
        try:
            print("Ollama starting. Ctrl+C or keypad 4 stops this instance.", flush=True)
            while not stop_file.exists():
                if child.poll() is not None:
                    raise RuntimeError("Ollama stopped. See the output above.")
                time.sleep(0.4)
        finally:
            if child.poll() is None:
                child.terminate()
                child.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-browser", action="store_true", help="Do not open the Village tab automatically.")
    parser.add_argument("--city-only", action="store_true", help="Start just NOVA City.")
    parser.add_argument("--stop", action="store_true", help="Ask running NOVA launchers to stop their own services.")
    parser.add_argument("--ollama-only", action="store_true", help="Start a locally managed Ollama instance.")
    parser.add_argument("--stop-ollama", action="store_true", help="Stop Ollama only if started by this launcher.")
    args = parser.parse_args()
    if args.ollama_only:
        try:
            run_managed_ollama()
        except KeyboardInterrupt:
            pass
        except (RuntimeError, OSError, subprocess.TimeoutExpired) as exc:
            raise SystemExit(str(exc)) from None
        return
    if args.stop_ollama:
        raise SystemExit(0 if request_stop("ollama") else 3)
    if args.stop:
        try:
            sent = request_stop()
        except OSError as exc:
            raise SystemExit(str(exc)) from None
        if not sent:
            print("No NOVA launcher with keypad stop support is running.", flush=True)
            raise SystemExit(3)
        print("NOVA shutdown requested.", flush=True)
        return
    apps = tuple(service for service in SERVICES if service.port == 8796) if args.city_only else SERVICES
    try:
        with stop_mailbox() as stop_file, running_apps(apps) as children:
            if not args.no_browser and ready(apps[0]):
                webbrowser.open(apps[0].url)
            if not children:
                print("No new services were started. Already running services are unchanged.", flush=True)
                return
            print("Leave this terminal open. Ctrl+C stops only the services started here.", flush=True)
            print("Ollama is managed separately. Ubuntu starts only when requested in NOVA Village.", flush=True)
            while not stop_file.exists():
                for service, child in children:
                    if child.poll() is not None:
                        raise RuntimeError(f"{service.name} stopped. See its output above.")
                time.sleep(0.5)
            print("NOVA shutdown requested by the keypad.", flush=True)
    except KeyboardInterrupt:
        pass
    except (RuntimeError, OSError, subprocess.TimeoutExpired) as exc:
        raise SystemExit(str(exc)) from None


if __name__ == "__main__":
    main()
