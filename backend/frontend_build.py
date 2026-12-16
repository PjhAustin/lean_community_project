"""Keep the local TypeScript output in sync with the checkout."""

from collections.abc import Iterable
from hashlib import sha256
import json
import logging
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Lock


class FrontendBuildError(RuntimeError):
    pass


_lock = Lock()
_log = logging.getLogger("uvicorn.error")


def _digest(root: Path, files: Iterable[Path]) -> str:
    result = sha256()
    for path in sorted(files):
        result.update(path.relative_to(root).as_posix().encode() + b"\0")
        result.update(sha256(path.read_bytes()).digest())
    return result.hexdigest()


def _sources(root: Path) -> str:
    # Match tsconfig.json. CSS and HTML are served directly, without tsc.
    return _digest(root, [
        root / "package.json", root / "package-lock.json", root / "tsconfig.json",
        *root.glob("*.ts"), *(root / "components").rglob("*.ts"),
    ])


def _run(root: Path, tool: str, *args: str) -> None:
    executable = shutil.which(tool)
    if not executable:
        raise FrontendBuildError(f"未找到 {tool}，请安装 Node.js 和 npm 后重启服务。")
    try:
        subprocess.run([executable, *args], cwd=root, check=True, timeout=180)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
        raise FrontendBuildError(f"{tool} {args[0]} 执行失败，请查看终端输出并修复后重试。") from exc


def _dependencies_ready(root: Path) -> bool:
    modules = root / "node_modules"
    if not (modules / "typescript/bin/tsc").is_file():
        return False
    try:
        installed = json.loads((modules / ".package-lock.json").read_bytes())["packages"]
        expected = json.loads((root / "package-lock.json").read_bytes())["packages"]
        return all(installed.get(name) == entry for name, entry in expected.items() if name)
    except (OSError, ValueError, KeyError):
        return False


def ensure_frontend(root: Path, *, startup: bool = False) -> None:
    """Serialize concurrent refreshes. Only startup may install dependencies."""
    with _lock:
        try:
            _ensure_frontend(root, startup)
        except OSError as exc:
            raise FrontendBuildError(f"无法读写前端文件，请检查项目路径和权限。{exc}") from exc


def _ensure_frontend(root: Path, startup: bool) -> None:
    dist = root / "dist"
    stamp = dist / ".build-sha256"
    source = _sources(root)
    if startup and not _dependencies_ready(root):
        _log.info("按 package-lock.json 安装前端依赖…")
        _run(root, "npm", "ci", "--include=dev", "--ignore-scripts", "--no-fund", "--no-audit")
    if stamp.is_file() and (dist / "main.js").is_file():
        if stamp.read_bytes() == (source + _digest(dist, dist.rglob("*.js"))).encode():
            return
    if not startup and not _dependencies_ready(root):
        raise FrontendBuildError("前端依赖已变化或缺失，请重启服务以自动安装依赖。")

    _log.info("正在更新前端…")
    dist.mkdir(exist_ok=True)
    # Compile separately so failed builds never overwrite working modules.
    with TemporaryDirectory(dir=root, prefix=".ts-build-") as tmp:
        output = Path(tmp)
        _run(root, "node", "node_modules/typescript/bin/tsc", "-p", "tsconfig.json", "--outDir", tmp)
        if not (output / "main.js").is_file() or source != _sources(root):
            raise FrontendBuildError("未生成入口文件或编译期间源码发生变化，请重试。")
        scripts = list(output.rglob("*.js"))
        signature = source + _digest(output, scripts)
        obsolete = set(dist.rglob("*.js")) - {dist / path.relative_to(output) for path in scripts}
        stamp.unlink(missing_ok=True)
        for script in scripts:
            target = dist / script.relative_to(output)
            target.parent.mkdir(parents=True, exist_ok=True)
            script.replace(target)
        for stale in obsolete:
            stale.unlink(missing_ok=True)
        stamp.write_text(signature, encoding="ascii")
