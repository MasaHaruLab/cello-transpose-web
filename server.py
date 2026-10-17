#!/usr/bin/env python3
"""Local helper for the cello transpose web app.

Serves the web UI and runs Audiveris (optical music recognition) on uploaded
score images. Only the Python standard library is used.

    python3 server.py [--port 8000] [--audiveris /path/to/Audiveris]
"""
import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "web"
WORK_DIR = ROOT / ".work"
MAX_UPLOAD = 60 * 1024 * 1024
AUDIVERIS_TIMEOUT = 600

AUDIVERIS_CANDIDATES = [
    "/Applications/Audiveris.app/Contents/MacOS/Audiveris",
    str(Path.home() / "Applications/Audiveris.app/Contents/MacOS/Audiveris"),
    "/opt/audiveris/bin/Audiveris",
    "/opt/audiveris/bin/audiveris",
]
ALLOWED_EXT = {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".gif", ".pdf"}

# Audiveris is memory hungry; run one recognition at a time.
omr_lock = threading.Lock()


def find_audiveris(explicit=None):
    for cand in [explicit, os.environ.get("AUDIVERIS")]:
        if cand:
            return cand if Path(cand).exists() or shutil.which(cand) else None
    for cand in AUDIVERIS_CANDIDATES:
        if Path(cand).exists():
            return cand
    return shutil.which("Audiveris") or shutil.which("audiveris")


def read_mxl(path):
    """Return the MusicXML text stored in a compressed .mxl file."""
    with zipfile.ZipFile(path) as zf:
        names = zf.namelist()
        rootfile = None
        if "META-INF/container.xml" in names:
            m = re.search(rb'full-path="([^"]+)"', zf.read("META-INF/container.xml"))
            if m:
                rootfile = m.group(1).decode("utf-8")
        if rootfile not in names:
            rootfile = next(n for n in names if n.endswith(".xml") and not n.startswith("META-INF"))
        return zf.read(rootfile).decode("utf-8")


def movement_key(path):
    m = re.search(r"\.mvt(\d+)\.mxl$", path.name)
    return int(m.group(1)) if m else 0


def recognize(audiveris, data, ext):
    """Run Audiveris on one image (or PDF) and return the MusicXML movements."""
    WORK_DIR.mkdir(exist_ok=True)
    job = Path(tempfile.mkdtemp(prefix="job-", dir=WORK_DIR))
    try:
        src = job / f"page{ext}"
        src.write_bytes(data)
        out = job / "out"
        cmd = [audiveris, "-batch", "-transcribe", "-export", "-output", str(out), "--", str(src)]
        started = time.time()
        with omr_lock:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=AUDIVERIS_TIMEOUT)
        log = (proc.stdout or "") + (proc.stderr or "")
        files = sorted(out.rglob("*.mxl"), key=movement_key)
        print(f"  Audiveris finished in {time.time() - started:.0f}s, {len(files)} movement(s)")
        if not files:
            return None, tail_log(log)
        return [read_mxl(f) for f in files], tail_log(log)
    finally:
        shutil.rmtree(job, ignore_errors=True)


def tail_log(log, lines=40):
    keep = [l for l in log.splitlines() if l.strip() and "JAVA_TOOL_OPTIONS" not in l]
    return "\n".join(keep[-lines:])


class Handler(SimpleHTTPRequestHandler):
    audiveris = None

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB_DIR), **kwargs)

    def end_headers(self):
        # Always fetch the latest app files after an update.
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "/api/" in (self.path or ""):
            sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if urlparse(self.path).path == "/api/status":
            return self.send_json(HTTPStatus.OK, {"audiveris": bool(self.audiveris)})
        return super().do_GET()

    def do_POST(self):
        url = urlparse(self.path)
        if url.path != "/api/recognize":
            return self.send_json(HTTPStatus.NOT_FOUND, {"error": "not found"})
        if not self.audiveris:
            return self.send_json(HTTPStatus.SERVICE_UNAVAILABLE,
                                  {"error": "电脑上没有找到 Audiveris，请先按说明安装。"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_UPLOAD:
            return self.send_json(HTTPStatus.BAD_REQUEST, {"error": "文件为空或太大（上限 60MB）。"})
        name = parse_qs(url.query).get("name", ["page.png"])[0]
        ext = Path(name).suffix.lower()
        if ext not in ALLOWED_EXT:
            ext = ".png"
        data = self.rfile.read(length)
        print(f"Recognizing {name} ({length // 1024} KB) ...")
        try:
            movements, log = recognize(self.audiveris, data, ext)
        except subprocess.TimeoutExpired:
            return self.send_json(HTTPStatus.GATEWAY_TIMEOUT, {"error": "识别超时（超过 10 分钟）。"})
        except Exception as exc:  # report anything else to the page
            return self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"识别出错：{exc}"})
        if not movements:
            return self.send_json(HTTPStatus.UNPROCESSABLE_ENTITY,
                                  {"error": "这张图没有识别出乐谱。", "log": log})
        return self.send_json(HTTPStatus.OK, {"movements": movements})


def lan_addresses():
    addrs = set()
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.168.0.1", 80))  # no packet is sent for UDP connect
            addrs.add(s.getsockname()[0])
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addrs.add(info[4][0])
    except OSError:
        pass
    return sorted(a for a in addrs if not a.startswith("127."))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--audiveris", help="path to the Audiveris executable")
    args = parser.parse_args()

    Handler.audiveris = find_audiveris(args.audiveris)
    server = ThreadingHTTPServer(("0.0.0.0", args.port), Handler)

    print("=" * 60)
    print("大提琴移调小助手已启动")
    if Handler.audiveris:
        print(f"识谱程序：{Handler.audiveris}")
    else:
        print("⚠️  没有找到 Audiveris，网页能打开但无法识谱。请先安装 Audiveris。")
    print("\n在 iPad 的 Safari 里打开下面任意一个网址（iPad 和电脑需连同一个 Wi-Fi）：")
    host = socket.gethostname()
    if host.endswith(".local"):
        print(f"  http://{host}:{args.port}")
    for addr in lan_addresses():
        print(f"  http://{addr}:{args.port}")
    print(f"\n本机测试：http://localhost:{args.port}")
    print("用完后关掉这个窗口（或按 Ctrl+C）即可停止。")
    print("=" * 60)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
