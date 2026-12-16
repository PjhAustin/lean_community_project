"""Regression coverage for an updated checkout with an old, ignored dist/."""

import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from backend.frontend_build import FrontendBuildError, ensure_frontend
from backend.main import app
from tests.test_http import exchange


class FrontendBuildTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.dist = self.root / "dist"
        self.source = self.root / "components/navigation.ts"
        self.script = self.dist / "components/navigation.js"
        self.source.parent.mkdir()
        self.source.write_text("new")
        (self.root / "main.ts").write_text("entry")
        (self.root / "tsconfig.json").write_text("{}")
        (self.root / "package.json").write_text("{}")
        self.lock = self.root / "package-lock.json"
        self.lock.write_text(json.dumps({"packages": {"node_modules/typescript": {"version": "1"}}}))
        self.run = self.enterContext(patch("backend.frontend_build._run", side_effect=self.fake_run))

    def fake_run(self, root, tool, *args):
        if tool == "npm":
            self.assertEqual(args[0], "ci")
            self.assertIn("--ignore-scripts", args)
            modules = root / "node_modules"
            (modules / "typescript/bin").mkdir(parents=True, exist_ok=True)
            (modules / "typescript/bin/tsc").touch()
            (modules / ".package-lock.json").write_bytes(self.lock.read_bytes())
            return
        self.assertEqual(tool, "node")
        output = Path(args[-1])
        (output / "main.js").write_text("entry")
        (output / "components").mkdir()
        (output / "components/navigation.js").write_bytes(self.source.read_bytes())

    def test_old_unstamped_dist_and_fresh_install(self):
        self.script.parent.mkdir(parents=True)
        (self.dist / "main.js").write_text("old entry")
        self.script.write_text("old")
        retired = self.dist / "removed.js"
        retired.touch()
        ensure_frontend(self.root, startup=True)
        self.assertEqual(self.script.read_text(), "new")
        self.assertFalse(retired.exists())
        ensure_frontend(self.root, startup=True)
        ensure_frontend(self.root)
        self.assertEqual([call.args[1] for call in self.run.call_args_list], ["npm", "node"])

    def test_detects_content_changes_missing_and_corrupt_modules(self):
        ensure_frontend(self.root, startup=True)
        modified = self.source.stat().st_mtime_ns
        self.source.write_text("v02")
        os.utime(self.source, ns=(modified, modified))
        ensure_frontend(self.root)
        self.assertEqual(self.script.read_text(), "v02")
        self.script.write_text("old")
        ensure_frontend(self.root)
        self.assertEqual(self.script.read_text(), "v02")
        self.script.unlink()
        ensure_frontend(self.root)
        self.assertEqual(self.script.read_text(), "v02")

    def test_dependency_update_requires_restart_and_reinstalls(self):
        ensure_frontend(self.root, startup=True)
        self.run.reset_mock()
        self.lock.write_text(self.lock.read_text().replace('"1"', '"2"'))
        with self.assertRaisesRegex(FrontendBuildError, "重启"):
            ensure_frontend(self.root)
        self.run.assert_not_called()
        ensure_frontend(self.root, startup=True)
        self.assertEqual([call.args[1] for call in self.run.call_args_list], ["npm", "node"])

    def test_failed_compile_does_not_publish_or_mark_current(self):
        ensure_frontend(self.root, startup=True)
        self.source.write_text("changed")
        self.run.side_effect = FrontendBuildError("compile failed")
        with self.assertRaises(FrontendBuildError):
            ensure_frontend(self.root, startup=True)
        self.assertEqual(self.script.read_text(), "new")
        self.run.side_effect = self.fake_run
        ensure_frontend(self.root)
        self.assertEqual(self.script.read_text(), "changed")


class FrontendHTTPTests(unittest.IsolatedAsyncioTestCase):
    async def test_failed_build_stops_startup_and_blocks_stale_homepage(self):
        with patch("backend.main.ensure_frontend", side_effect=FrontendBuildError("compile failed")):
            with self.assertRaises(FrontendBuildError):
                async with app.router.lifespan_context(app):
                    self.fail("Startup accepted a stale frontend")
            status, body = await exchange("GET", "/")
            self.assertEqual(status, 503)
            self.assertEqual(body["error"]["code"], "FRONTEND_BUILD_FAILED")
