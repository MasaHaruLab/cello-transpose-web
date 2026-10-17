#!/bin/bash
# Double-click on macOS to start the local helper.
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "没有找到 python3。请在弹出的窗口里安装「命令行开发者工具」，装好后再双击本文件。"
  xcode-select --install 2>/dev/null
  read -r -p "按回车键关闭…"
  exit 1
fi
python3 server.py "$@"
