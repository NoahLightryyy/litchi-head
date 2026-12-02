#!/bin/bash
# 荔枝头 · 大师人格评测试跑（macOS）
# 用法：在 Finder 里双击本文件。
# 做的事：用项目虚拟环境运行 AP-002 的分项打分验证（14 个情景 × 3 次 = 42 次模型调用，约 6 分钟）。
# 输出同时写入 logs/persona-eval-latest.log。

set -u
cd "$(dirname "$0")" || exit 1
ROOT="$(pwd)"
VENV_DIR="${LITCHI_VENV:-$ROOT/.venv}"
LOG="$ROOT/logs/persona-eval-latest.log"
mkdir -p "$ROOT/logs"

if [ ! -x "$VENV_DIR/bin/python" ]; then
  echo "❌ 没有找到项目虚拟环境（$VENV_DIR）。请先双击 start.command 完成首次安装。" | tee "$LOG"
  exit 1
fi

{
  echo "开始时间：$(date '+%Y-%m-%d %H:%M:%S')"
  "$VENV_DIR/bin/python" scripts/persona_eval.py --suite dimensions --runs 3
  echo "退出码：$?"
  echo "结束时间：$(date '+%Y-%m-%d %H:%M:%S')"
} 2>&1 | tee "$LOG"
