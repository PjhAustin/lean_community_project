"""Fault injection tests never fabricate successful Lean checking results."""

import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

from pydantic import ValidationError

from backend.lean_interface import LeanBackendError, LeanInterface
from backend.level_loader import load_levels
from backend.models import CheckRequest


class FailureTests(unittest.TestCase):
    def assert_code(self, expected, function):
        with self.assertRaises(LeanBackendError) as caught:
            function()
        self.assertEqual(caught.exception.code, expected)

    def test_missing_backend(self):
        with tempfile.TemporaryDirectory() as directory:
            self.assert_code("LEAN_UNAVAILABLE", lambda: LeanInterface(Path(directory)).run_command("#check Nat"))

    def test_protocol_errors(self):
        for text in ["", "not json", "null", "[]", "{}", '{"env":true}', '{"env":-1}', '{"env":0}\n{"env":1}']:
            with self.subTest(response=text):
                self.assert_code("LEAN_PROTOCOL_ERROR", lambda: LeanInterface._decode(text))

    def test_repl_error(self):
        self.assert_code("LEAN_REPL_ERROR", lambda: LeanInterface._decode('{"message":"invalid command"}'))

    def test_process_exit_and_malformed_output(self):
        faults = [
            ("import sys; sys.stderr.write('intentional transport failure'); sys.exit(7)", "LEAN_PROCESS_ERROR"),
            ("print('invalid JSON')", "LEAN_PROTOCOL_ERROR"),
            ("import sys; sys.stdout.buffer.write(bytes([255]))", "LEAN_COMMUNICATION_ERROR"),
        ]
        for source, error_code in faults:
            lean = LeanInterface()
            with self.subTest(error=error_code), patch.object(
                lean, "_launch_configuration", return_value=([sys.executable, "-c", source], Path.cwd(), dict(os.environ))
            ):
                self.assert_code(error_code, lambda: lean.run_command("#check Nat"))

    def test_timeout_reaps_process(self):
        lean = LeanInterface(timeout=0.15)
        with tempfile.TemporaryDirectory() as directory:
            pid_file = Path(directory) / "pid"
            source = "import os, pathlib, sys, time; pathlib.Path(sys.argv[1]).write_text(str(os.getpid())); time.sleep(30)"
            with patch.object(lean, "_launch_configuration", return_value=(
                [sys.executable, "-c", source, str(pid_file)], Path.cwd(), dict(os.environ)
            )):
                start = time.monotonic()
                self.assert_code("LEAN_TIMEOUT", lambda: lean.run_command("#check Nat"))
                self.assertLess(time.monotonic() - start, 5)
                self.assertTrue(pid_file.exists())
                with self.assertRaises(ProcessLookupError):
                    os.kill(int(pid_file.read_text()), 0)

    def test_client_cannot_supply_source_or_context(self):
        for extra in [{"cmd": "#eval IO.println 1"}, {"context": []}, {"env": 0}, {"path": "/tmp/test.lean"}]:
            with self.subTest(extra=extra), self.assertRaises(ValidationError):
                CheckRequest.model_validate({"levelId": "level_01", "moduleId": "nat", **extra})
        for module_id in ["nat\n#eval 1", "../nat", "nat; echo test"]:
            with self.subTest(module_id=module_id), self.assertRaises(ValidationError):
                CheckRequest(levelId="level_01", moduleId=module_id)

    def test_broken_configuration_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            with self.assertRaises(ValueError):
                load_levels(path)
            (path / "bad.json").write_text('{"id":"test","title":"test","contexts":[],"modules":['
                '{"id":"nat","name":"Nat","expression":"Nat","type":"Type","category":"type",'
                '"contextId":"missing","checkTarget":"Nat"}]}')
            with self.assertRaises(ValueError):
                load_levels(path)


if __name__ == "__main__":
    unittest.main()
