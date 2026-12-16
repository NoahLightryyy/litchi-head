#!/bin/bash
# 荔枝头 · 一键启动 3D 版（macOS）
# 用法：在 Finder 里双击本文件。
# 做的事：确认后端（8000）→ 需要时构建 3D 前端 → 启动 3D 前端（3010）→ 打开 3D 市场总览。
# 关闭本窗口或按 Ctrl+C，会停止本窗口启动的服务；之前已经在运行的服务不受影响。

set -u
cd "$(dirname "$0")" || exit 1
ROOT="$(pwd)"
# 后端代码：本仓库装好了 Python 环境就用本仓库；没有（单独的 3D 工作目录）就用旁边的主仓 litchi-head
MAIN="${LITCHI_MAIN:-$ROOT}"
[ -x "$MAIN/.venv/bin/python" ] || MAIN="$ROOT/../litchi-head"
BACKEND_PORT=8000
FRONTEND_PORT="${LITCHI_3D_PORT:-3010}"
BACKEND_URL="http://127.0.0.1:${BACKEND_PORT}/api/health"
FRONTEND_URL="http://localhost:${FRONTEND_PORT}"
ENTRY_URL="${FRONTEND_URL}/3d/market"
LOG_DIR="$ROOT/logs"
BACKEND_LOG="$LOG_DIR/launcher-3d-backend.log"
FRONTEND_LOG="$LOG_DIR/launcher-3d-frontend.log"
BACKEND_PID=""
FRONTEND_PID=""

say()  { printf '%s\n' "$*"; }
step() { printf '\n▶ %s\n' "$*"; }
fail() {
  printf '\n❌ %s\n' "$1"
  shift
  for line in "$@"; do printf '   %s\n' "$line"; done
  printf '\n按回车键关闭窗口…'
  read -r _ || true
  exit 1
}

cleanup() {
  trap - EXIT INT TERM
  if [ -n "$FRONTEND_PID" ] || [ -n "$BACKEND_PID" ]; then
    say ""
    say "正在停止本窗口启动的服务…"
  fi
  for pid in $FRONTEND_PID $BACKEND_PID; do
    pkill -TERM -P "$pid" 2>/dev/null
    kill -TERM "$pid" 2>/dev/null
  done
  wait 2>/dev/null
}
trap cleanup EXIT
trap 'exit 130' INT TERM

http_ok() { curl -fsS -o /dev/null --max-time 5 "$1" 2>/dev/null; }
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

wait_for() {  # wait_for <url> <pid> <seconds>
  local url="$1" pid="$2" left="$3"
  while [ "$left" -gt 0 ]; do
    http_ok "$url" && return 0
    kill -0 "$pid" 2>/dev/null || return 2
    sleep 1
    left=$((left - 1))
  done
  return 1
}

say "🍒 荔枝头 · 一键启动 3D 版"
mkdir -p "$LOG_DIR"

# ── 1. 后端（8000）──────────────────────────────────────────────
step "检查后端（端口 ${BACKEND_PORT}）"
if http_ok "$BACKEND_URL"; then
  say "后端已经在运行，直接使用。"
else
  port_busy "$BACKEND_PORT" && fail "端口 ${BACKEND_PORT} 被其他程序占用，但不是荔枝头后端。" \
    "查看占用者：lsof -nP -iTCP:${BACKEND_PORT} -sTCP:LISTEN"
  [ -x "$MAIN/.venv/bin/python" ] || fail "没有找到主仓的 Python 环境：$MAIN/.venv" \
    "请先在主仓 litchi-head 里双击 start.command 完成一次安装，然后再用本文件。"
  say "启动后端（主仓：$MAIN）"
  # --loop asyncio：默认的 uvloop 自己解析域名，会绕过 src/utils/dns_fallback.py 的备用解析
  (cd "$MAIN" && PYTHONUTF8=1 exec .venv/bin/python -m uvicorn backend.main:app \
    --host 127.0.0.1 --port "$BACKEND_PORT" --loop asyncio) > "$BACKEND_LOG" 2>&1 &
  BACKEND_PID=$!
  wait_for "$BACKEND_URL" "$BACKEND_PID" 90
  case $? in
    0) say "后端就绪。" ;;
    2) tail -n 30 "$BACKEND_LOG"; BACKEND_PID=""; fail "后端启动后立即退出。" "完整日志：$BACKEND_LOG" ;;
    *) tail -n 30 "$BACKEND_LOG"; fail "后端 90 秒内没有就绪。" "完整日志：$BACKEND_LOG" ;;
  esac
fi

# ── 2. 3D 前端（3010）───────────────────────────────────────────
if http_ok "$FRONTEND_URL"; then
  say ""
  say "3D 前端已经在运行，直接打开浏览器。"
  command -v open >/dev/null 2>&1 && open "$ENTRY_URL"
  if [ -n "$BACKEND_PID" ]; then
    say "后端由本窗口启动：关闭本窗口会停止后端。"
    wait "$BACKEND_PID"
  fi
  exit 0
fi
port_busy "$FRONTEND_PORT" && fail "端口 ${FRONTEND_PORT} 被占用，但没有响应。" \
  "查看占用者：lsof -nP -iTCP:${FRONTEND_PORT} -sTCP:LISTEN"

step "检查 Node.js 和 pnpm"
command -v node >/dev/null 2>&1 || fail "没有找到 Node.js。" "请从 https://nodejs.org/ 安装 LTS 版本后重试。"
if command -v pnpm >/dev/null 2>&1; then
  pnpm_run() { pnpm "$@"; }
elif command -v corepack >/dev/null 2>&1; then
  pnpm_run() { corepack pnpm@10.33.0 "$@"; }
else
  fail "没有找到 pnpm。" "请执行：npm install -g pnpm@10.33.0 后重试。"
fi
# 锁定文件有变化时也要重装，否则新增的依赖会缺失、构建失败
# 依赖目录要清空重装时 pnpm 会停下来问 Y/n，双击启动的人不该看到，直接重装
LOCK_STAMP="frontend/node_modules/.litchi-lock.yaml"
if ! cmp -s frontend/pnpm-lock.yaml "$LOCK_STAMP"; then
  step "安装 3D 前端依赖（首次或依赖有更新，约 1–3 分钟）"
  pnpm_run --dir frontend install --frozen-lockfile --config.confirmModulesPurge=false || fail "前端依赖安装失败。" "请检查网络后重试。"
  cp frontend/pnpm-lock.yaml "$LOCK_STAMP"
fi

# 构建产物记下是哪次提交构建的；代码有变化才重新构建
STAMP="frontend/.next/litchi-3d-build-head"
HEAD_SHA="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
NEED_BUILD=0
if [ ! -f frontend/.next/BUILD_ID ] || [ "$(cat "$STAMP" 2>/dev/null)" != "$HEAD_SHA" ]; then
  NEED_BUILD=1
elif [ -n "$(git status --porcelain -- frontend 2>/dev/null | head -n 1)" ]; then
  NEED_BUILD=1
fi
if [ "$NEED_BUILD" -eq 1 ]; then
  step "构建 3D 前端（首次或代码有更新，约 1–2 分钟）"
  NEXT_PUBLIC_API_URL=/api LITCHI_BACKEND_URL="http://localhost:${BACKEND_PORT}" \
    pnpm_run --dir frontend build > "$FRONTEND_LOG" 2>&1 \
    || { tail -n 30 "$FRONTEND_LOG"; fail "3D 前端构建失败。" "完整日志：$FRONTEND_LOG"; }
  printf '%s\n' "$HEAD_SHA" > "$STAMP"
fi

step "启动 3D 前端（端口 ${FRONTEND_PORT}）"
LITCHI_BACKEND_URL="http://localhost:${BACKEND_PORT}" \
  pnpm_run --dir frontend exec next start --port "$FRONTEND_PORT" >> "$FRONTEND_LOG" 2>&1 &
FRONTEND_PID=$!
wait_for "$FRONTEND_URL" "$FRONTEND_PID" 60
case $? in
  0) say "3D 前端就绪。" ;;
  2) tail -n 30 "$FRONTEND_LOG"; FRONTEND_PID=""; fail "3D 前端启动后立即退出。" "完整日志：$FRONTEND_LOG" ;;
  *) tail -n 30 "$FRONTEND_LOG"; fail "3D 前端 60 秒内没有就绪。" "完整日志：$FRONTEND_LOG" ;;
esac

say ""
say "✅ 已启动：${ENTRY_URL}"
say "   展示时保持本窗口打开；关闭窗口或按 Ctrl+C 即停止。"
command -v open >/dev/null 2>&1 && open "$ENTRY_URL"
wait
