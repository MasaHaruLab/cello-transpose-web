# cello-transpose-web

大提琴乐谱移调网页：在 iPad 上传乐谱截图，选择往下移几度，生成用低音谱号排版的新谱，可以打印或存成 PDF。

识谱（把图片认成音符）在你自己的 Mac 上进行，所以用的时候 Mac 要开着这个小助手，iPad 和 Mac 连同一个 Wi-Fi。全程免费，不需要联网服务或 API。

## 一次性安装（Mac，约 10 分钟）

1. **安装识谱软件 Audiveris**
   - 打开 <https://github.com/Audiveris/audiveris/releases>，在最新版本的 Assets 里下载 `Audiveris-<版本号>-macosx-arm64.dmg`（Apple 芯片 M1/M2/M3/M4 选 arm64）。
   - 双击 dmg，把 `Audiveris.app` 拖进「应用程序」。
   - 这个软件没有苹果签名，新版 macOS 会弹出只有「完成 / 移到废纸篓」的提示。**点「完成」，不要点废纸篓**，然后打开「终端」（启动台里搜“终端”），粘贴下面这行并回车（可能要求输入开机密码，输入时屏幕不显示，输完回车即可）：

     ```
     sudo xattr -dr com.apple.quarantine /Applications/Audiveris.app
     ```

     之后双击 Audiveris 就能打开了。看到 Audiveris 窗口后可以关掉它，以后不需要再手动打开。
2. **下载本项目**
   - 在本仓库页面点 `Code → Download ZIP`，解压到任意位置（比如「文稿」文件夹）。
3. **第一次启动**
   - 同样会被系统拦下。在「终端」里输入 `xattr -dr com.apple.quarantine `（末尾有一个空格），再把解压出的文件夹拖进终端窗口，回车。
   - 之后双击文件夹里的 `start.command` 就能启动。
   - 如果提示安装「命令行开发者工具」，点「安装」，装好后再打开一次 `start.command`。
   - 如果 Mac 询问「是否允许 python3 接受传入的网络连接」，点「允许」。

## 每次使用

1. 在 Mac 上双击 `start.command`，弹出的窗口会显示一个网址，形如 `http://192.168.1.23:8000`。窗口不要关。
2. 在 iPad 的 Safari 里打开这个网址。右上角的圆点是绿色就说明连上了。
   - 小技巧：点 Safari 的分享按钮 →「添加到主屏幕」，以后就像 App 一样从桌面打开。（Mac 换了网络时 IP 地址可能会变，以窗口里显示的为准。）
3. **① 上传**：选择截图（可多选，也可以直接选 PDF），用 ↑↓ 调整页的顺序，点「开始识别」。每页大约 10～30 秒。
4. **② 校对**：对照原图检查识别结果，点一下音符就能修改：
   - 音高：高一级/低一级（自动跟随调号）、高/低八度、♭ ♮ ♯
   - 时值：全音符到十六分音符、附点
   - 谱号：**行中间的换谱号（尤其是次中音谱号）经常认不出来**，那几小节的音会整体错位。点该段的第一个音，再点正确的谱号，后面的音会按谱面位置自动重新计算，直到下一个谱号为止。
   - 变成休止符、复制、删除，以及「撤销」
5. **③ 移调**：选择往下移的音程（小二度到纯八度，还可以再降 1～2 个八度）。调号自动换算。默认用低音谱号，音高的段落自动换成次中音谱号（也可以选中音谱号、高音谱号，或者全部用低音谱号），原谱的指法默认去掉（移调后不再适用）。如果有音低于大提琴最低音（空弦 C），会标红提示。
6. 点「打印 / 存成 PDF」：在 iPad 的打印界面可以直接打印，也可以点分享按钮 →「存储到文件」，得到一份 PDF。

校对过的谱子会自动保存在 iPad 上，不小心关掉网页后，回到「① 上传」可以继续。

用完后关掉 Mac 上的 `start.command` 窗口即可。

## 常见问题

- **双击后提示只能「移到废纸篓」**：点「完成」，按上面安装步骤里的 `xattr` 命令处理一次即可。

- **右上角圆点是红色**：Mac 上的小助手没开，或者 iPad 和 Mac 不在同一个 Wi-Fi。
- **提示「电脑上没有找到 Audiveris」**：确认 `Audiveris.app` 在「应用程序」文件夹里。如果装在别处，可以在终端里运行 `python3 server.py --audiveris /路径/Audiveris.app/Contents/MacOS/Audiveris`。
- **某一页识别失败**：尽量截清晰、完整的谱面，不要截得太小。展开「识别日志」可以看到具体原因。

---

## Development

- `server.py` — stdlib-only HTTP server: serves `web/` and exposes `POST /api/recognize?name=<file>` (raw image/PDF body → runs `Audiveris -batch -transcribe -export` → returns `{"movements": [MusicXML…]}`) and `GET /api/status`.
- `web/js/musicxml.js` — pure MusicXML logic: page merge, transposition (key signatures, enharmonic respelling beyond 6 sharps/flats, chord symbols), clef rewrite, accidental recomputation, note editing, mid-staff clef correction (`changeClefAt`).
- `web/js/app.js` — UI (upload → proof-read → transpose → print), rendering via vendored Verovio (`web/vendor/`).
- Tests: `npm install && npm test`. `tests/fixtures/omr-missed-clefs.musicxml` is real Audiveris 5.11 output of the rendered `cello-d-major.musicxml` fixture, in which the mid-staff tenor/bass clef changes were missed.
