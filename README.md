# 大提琴移调网页 · Cello Transpose

把大提琴谱移到更顺手的音区。上传谱面后，先对照原谱，校正漏掉的谱号和错音，再选下移的音程。网页会把低于空弦 C 的音标红，方便打印前再看一遍。

**先在电脑上试**。下载本仓 main 分支的 ZIP，解压后在含 server.py 的目录打开终端。下面用 macOS、Python 3、Node.js 24 和 npm。测试自带 D 大调乐谱，会检查下移小三度得到 B 大调，以及漏谱号的修正。识别新图片需要另装 [Audiveris](https://github.com/Audiveris/audiveris)，跑测试和打开页面都能省去这一步。

下面先跑测试，检查首页和识谱软件状态，再启动一个只让这台电脑访问的网页。

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm test
python3 - <<'PY'
from server import Handler, ThreadingHTTPServer, find_audiveris
from threading import Thread
from urllib.request import urlopen
Handler.audiveris = find_audiveris(None)
with ThreadingHTTPServer(("127.0.0.1",0), Handler) as httpd:
    worker = Thread(target=httpd.serve_forever, daemon=True)
    worker.start()
    try:
        url = "http://127.0.0.1:%d" % httpd.server_port
        print(urlopen(url + "/").status, urlopen(url + "/api/status").read().decode())
    finally:
        httpd.shutdown()
        worker.join()
PY
python3 -c 'from server import Handler, ThreadingHTTPServer, find_audiveris; Handler.audiveris=find_audiveris(None); ThreadingHTTPServer(("127.0.0.1", 8765), Handler).serve_forever()'
```

看到 11 项通过后，打开 <http://127.0.0.1:8765/>。状态里的 `audiveris` 为 true 说明找到程序，实际识谱结果仍要逐小节核对。用完按 Ctrl+C。最后一条命令用本机地址启动，iPad 无法直接访问它。上传和识谱都在本机进行。

排谱用 [Verovio 6.3.0](https://www.verovio.org/)（LGPL-3.0，见 web/vendor/README.md）。本仓自己的代码用 MIT 许可证，见 LICENSE。

## English

Transpose a cello score, correct notes and missed clef changes, and check for pitches below open C before printing. Download the main branch ZIP and run the block above from the extracted folder with Python 3, Node.js 24 and npm on macOS. The 11 tests use a bundled score. Open <http://127.0.0.1:8765/> on the same computer and stop with Ctrl+C. Audiveris is only required for new scans. A true status means the program was found. Proofread every scan. Rendering uses Verovio 6.3.0 (LGPL-3.0). The code in this repository is MIT licensed.
