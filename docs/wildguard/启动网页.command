#!/bin/zsh
cd -- "$(dirname -- "$0")" || exit 1
python3 - <<'PY'
import errno
import subprocess
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen

url = "http://localhost:8765/"

def open_page():
    result = subprocess.run(
        ["/usr/bin/open", "-a", "Google Chrome", url],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    if result.returncode:
        subprocess.run(["/usr/bin/open", url], check=False)

try:
    server = ThreadingHTTPServer(("127.0.0.1", 8765), SimpleHTTPRequestHandler)
except OSError as error:
    if error.errno == errno.EADDRINUSE:
        try:
            with urlopen(url, timeout=2) as response:
                existing = response.read(12000).decode("utf-8", errors="replace")
            if "<title>WildGuard</title>" in existing:
                print("WildGuard 已在运行，正在打开网页。")
                open_page()
                sys.exit(0)
        except (OSError, ValueError):
            pass
    print("网页未能启动：", error)
    input("按回车关闭窗口。")
    sys.exit(1)

print("WildGuard 网页：" + url, flush=True)
print("正在打开 Chrome。请保持此终端窗口开启；按 Control+C 停止服务。", flush=True)
threading.Thread(target=open_page, daemon=True).start()
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
finally:
    server.server_close()
PY
