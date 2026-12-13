"""A bounded JSON conversation with the real upstream REPL, per request."""
import json
import os
import selectors
import subprocess
import time
from backend.lean_interface import LeanBackendError, LeanInterface


class LeanSession:
    def __init__(self, lean: LeanInterface):
        self.lean = lean
        self.output = b""
        self.stderr = b""

    def __enter__(self):
        argv, cwd, environment = self.lean._launch_configuration()
        try:
            self.process = subprocess.Popen(argv, cwd=cwd, env=environment,
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                start_new_session=True, bufsize=0)
        except OSError as exc:
            raise LeanBackendError("LEAN_UNAVAILABLE", str(exc)) from exc
        self.selector = selectors.DefaultSelector()
        self.selector.register(self.process.stdout, selectors.EVENT_READ, "stdout")
        self.selector.register(self.process.stderr, selectors.EVENT_READ, "stderr")
        self.deadline = time.monotonic() + self.lean.timeout
        return self

    def request(self, payload: dict) -> dict:
        try:
            self.process.stdin.write((json.dumps(payload, ensure_ascii=False) + "\n\n").encode())
            while True:
                if b"\n\n" in self.output:
                    frame, self.output = self.output.split(b"\n\n", 1)
                    value = json.loads(frame)
                    if not isinstance(value, dict):
                        raise ValueError("REPL response is not an object")
                    return value
                remaining = self.deadline - time.monotonic()
                if remaining <= 0:
                    raise LeanBackendError("LEAN_TIMEOUT", "Lean 证明检查超时。")
                events = self.selector.select(remaining)
                if not events:
                    raise LeanBackendError("LEAN_TIMEOUT", "Lean 证明检查超时。")
                for key, _ in events:
                    data = os.read(key.fileobj.fileno(), 65536)
                    if not data:
                        self.selector.unregister(key.fileobj)
                        if key.data == "stdout":
                            raise LeanBackendError("LEAN_PROCESS_ERROR", "Lean REPL 提前关闭通信。" + self.stderr.decode(errors="replace"))
                    elif key.data == "stdout":
                        self.output += data
                        if len(self.output) > 1_000_000:
                            raise ValueError("REPL response exceeds protocol limit")
                    else:
                        self.stderr = (self.stderr + data)[-65536:]
        except (OSError, UnicodeError, ValueError) as exc:
            raise LeanBackendError("LEAN_PROTOCOL_ERROR", str(exc)) from exc

    def __exit__(self, *_):
        self.selector.close()
        self.lean._kill(self.process)
        self.process.wait()
        for stream in (self.process.stdin, self.process.stdout, self.process.stderr):
            stream.close()
