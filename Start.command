#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="$HOME/.local/bin:$HOME/.elan/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
for tool in uv node npm elan lake git; do
  command -v "$tool" >/dev/null || { echo "缺少 $tool，请先安装。"; exit 1; }
done
state="$PWD/.venv/local"
py="$state/bin/python"
if [[ ! -x "$py" ]]; then
  uv venv --python 3.13 "$state"
fi
echo "检查 Python 依赖…"
if ! cmp -s requirements.lock.txt "$state/requirements.lock.txt" || ! "$py" -c 'import uvicorn,fastapi,pydantic_core' 2>/dev/null; then
  uv pip sync --python "$py" requirements.lock.txt
  uv pip check --python "$py"
  cp requirements.lock.txt "$state/"
fi

# Keep the downloaded build artifacts separate from native builds on this Mac.
backup() {
  if [[ -d "$1" && ! -e "$state/$2" ]]; then
    mv "$1" "$state/$2"
  fi
}
if ! cmp -s frontend/package-lock.json "$state/package-lock.json" || [[ ! -f frontend/node_modules/typescript/bin/tsc ]]; then
  backup frontend/node_modules original-node_modules
  npm --prefix frontend ci --ignore-scripts --no-fund --no-audit
  cp frontend/package-lock.json "$state/"
fi
npm --prefix frontend run build
if ! cmp -s lean/repl-version.json "$state/repl-version.json" || [[ ! -x lean/repl/.lake/build/bin/repl ]]; then
  echo "正在安装项目指定的 Lean 并编译 REPL，首次运行可能需要几分钟…"
  if [[ -d lean/repl/.git ]]; then
    backup lean/repl/.lake original-lake
  fi
  "$py" scripts/setup_repl.py
  cp lean/repl-version.json "$state/"
fi
echo "验证 Lean 证明环境…"
"$py" -c 'from backend.lean_interface import LeanInterface
r = LeanInterface(timeout=30).run_command("example (P Q : Prop) (h : P → Q) (hp : P) : Q := by exact h hp")
if "env" not in r or any(m.get("severity") == "error" for m in r.get("messages", [])):
    raise SystemExit(str(r))'
if [[ "${1:-}" == --test ]]; then
  npm --prefix frontend test
  "$py" -m unittest discover -s tests -v
  exec "$py" scripts/verify_checks.py
fi
echo "按 Ctrl+C 停止服务。"
exec "$py" - <<'PY'
import socket, threading, webbrowser, urllib.request
import uvicorn
with socket.socket() as listener:
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        listener.bind(("127.0.0.1", 8000))
    except OSError as e:
        import errno
        if e.errno != errno.EADDRINUSE:
            raise
        listener.bind(("127.0.0.1", 0))
    url = f"http://127.0.0.1:{listener.getsockname()[1]}/"
    print(url, flush=True)
    listener.listen()
    def show():
        with urllib.request.urlopen(url + "api/chapters", timeout=20) as response:
            if response.status == 200:
                webbrowser.open(url)
    threading.Thread(target=show, daemon=True).start()
    uvicorn.Server(uvicorn.Config("backend.main:app")).run(sockets=[listener])
PY
