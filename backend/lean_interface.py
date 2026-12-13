"""One isolated, real Lean REPL process per trusted server command."""

import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
from typing import Any


ROOT = Path(__file__).resolve().parents[1]


class LeanBackendError(RuntimeError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class LeanInterface:
    def __init__(self, root: Path = ROOT, timeout: float = 10.0):
        if timeout <= 0:
            raise ValueError("timeout must be positive")
        self.root = root
        self.timeout = timeout

    def _launch_configuration(self) -> tuple[list[str], Path, dict[str, str]]:
        repl = self.root / "lean" / "repl"
        executable = repl / ".lake" / "build" / "bin" / "repl"
        lake = shutil.which("lake")
        if lake is None or not executable.is_file():
            raise LeanBackendError(
                "LEAN_UNAVAILABLE", "Lean REPL 未安装或未构建，请运行 scripts/setup_repl.py。"
            )
        try:
            lock = json.loads((self.root / "lean" / "repl-version.json").read_text())
            local_toolchain = (self.root / "lean" / "lean-toolchain").read_text().strip()
            repl_toolchain = (repl / "lean-toolchain").read_text().strip()
            if not isinstance(lock, dict) or not isinstance(lock.get("toolchain"), str):
                raise ValueError("REPL 锁定配置缺少有效的 toolchain。")
        except (OSError, ValueError) as exc:
            raise LeanBackendError("LEAN_CONFIGURATION_ERROR", str(exc)) from exc
        if local_toolchain != lock["toolchain"] or repl_toolchain != local_toolchain:
            raise LeanBackendError("LEAN_VERSION_MISMATCH", "Lean 与 REPL 的锁定版本不一致。")
        # Runtime must not download a missing toolchain. Installation is explicit.
        elan = shutil.which("elan")
        if elan is None:
            raise LeanBackendError("LEAN_UNAVAILABLE", "未找到 elan。")
        environment = dict(os.environ, ELAN_TOOLCHAIN=local_toolchain)
        try:
            available = subprocess.run(
                [elan, "which", "lean"], cwd=repl, env=environment,
                capture_output=True, text=True, timeout=self.timeout, check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise LeanBackendError("LEAN_TIMEOUT", "检查 Lean 安装状态超时。") from exc
        except OSError as exc:
            raise LeanBackendError("LEAN_UNAVAILABLE", str(exc)) from exc
        if available.returncode:
            raise LeanBackendError("LEAN_UNAVAILABLE", available.stderr.strip())
        return [lake, "env", str(executable)], repl, environment

    def run_command(self, command: str) -> dict[str, Any]:
        """Internal only: never pass an HTTP request's source text here."""
        argv, cwd, environment = self._launch_configuration()
        payload = json.dumps({"cmd": command}, ensure_ascii=False) + "\n\n"
        try:
            process = subprocess.Popen(
                argv, cwd=cwd, env=environment, stdin=subprocess.PIPE,
                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                text=True, encoding="utf-8", start_new_session=True,
            )
        except OSError as exc:
            raise LeanBackendError("LEAN_UNAVAILABLE", str(exc)) from exc
        try:
            stdout, stderr = process.communicate(payload, timeout=self.timeout)
        except subprocess.TimeoutExpired as exc:
            # Kill descendants as well as the launcher, then reap the child.
            self._kill(process)
            process.communicate()
            raise LeanBackendError("LEAN_TIMEOUT", "Lean 类型检查超时。") from exc
        except (OSError, UnicodeError) as exc:
            self._kill(process)
            process.wait()
            raise LeanBackendError("LEAN_COMMUNICATION_ERROR", str(exc)) from exc
        if process.returncode:
            raise LeanBackendError(
                "LEAN_PROCESS_ERROR",
                f"Lean REPL 异常退出（{process.returncode}）：{stderr.strip()}",
            )
        return self._decode(stdout)

    @staticmethod
    def _kill(process: subprocess.Popen) -> None:
        try:
            if os.name == "posix":
                os.killpg(process.pid, signal.SIGKILL)
            else:
                process.kill()
        except ProcessLookupError:
            pass

    @staticmethod
    def _decode(stdout: str) -> dict[str, Any]:
        try:
            response = json.loads(stdout)
        except (ValueError, TypeError) as exc:
            raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean REPL 未返回有效的单个 JSON 响应。") from exc
        if not isinstance(response, dict):
            raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean REPL 响应必须是 JSON 对象。")
        if "message" in response:
            raise LeanBackendError("LEAN_REPL_ERROR", str(response["message"]))
        if type(response.get("env")) is not int or response["env"] < 0:
            raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean REPL 响应缺少有效的环境编号。")
        return response

