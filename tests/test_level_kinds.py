import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from backend.level_loader import load_levels
from backend.models import Level
from backend.main import app
from tests.test_http import exchange


def exercise_level(kind):
    data = {"id": "framework_test", "title": "框架测试", "kind": kind,
            "contexts": [{"id": "ctx", "bindings": []}]}
    if kind == "tree":
        data["tree"] = {"prompt": "测试占位", "contextId": "ctx", "rootGoal": {"id": "root", "expression": "目标占位"},
                        "methods": [{"id": "method_a", "label": "方法占位"}]}
    else:
        data["code"] = {"prompt": "测试占位", "contextId": "ctx", "starterCode": "",
                        "allowedMethods": [{"id": "method_a", "label": "方法占位"}]}
    return data


class KindValidationTests(unittest.TestCase):
    def test_explanation_references_registered_methods(self):
        data = json.loads((Path(__file__).resolve().parents[1] / "tests/fixtures/proof/levels/level_02.json").read_text())
        tree = data["tree"]
        tree.pop("nextLevelId")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "level.json"
            for invalid in ({"methodId": "hp"}, {"arguments": ["missing"]}):
                rule = tree["explanations"][0]
                path.write_text(json.dumps({**data, "tree": {**tree, "explanations": [{**rule, **invalid}]}}))
                with self.assertRaisesRegex(ValueError, "Unknown method or term"):
                    load_levels(Path(directory))


    def test_introduction_cannot_reference_missing_cards_or_skip_to_another_level(self):
        import copy
        original = json.loads((Path(__file__).resolve().parents[1] / "tests/fixtures/proof/levels/level_02.json").read_text())
        original["tree"].pop("nextLevelId")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "level.json"
            for mutation in ("missing_card", "non_proof_conversion", "next_level"):
                data = copy.deepcopy(original)
                introduction = data["introduction"]
                if mutation == "missing_card":
                    introduction["pages"][0]["flipIds"] = ["missing"]
                elif mutation == "non_proof_conversion":
                    next(page for page in introduction["pages"] if page.get("conversion"))["conversion"]["afterId"] = "implication"
                else:
                    introduction["nextLevelId"] = "level_02_1"
                path.write_text(json.dumps(data))
                with self.subTest(mutation=mutation), self.assertRaises(ValueError):
                    load_levels(Path(directory))

    def test_all_kinds_and_mismatched_configuration(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "level.json"
            for data in [{"id": "md", "title": "M", "kind": "markdown", "markdownFile": "content/md.md"},
                         exercise_level("tree"), exercise_level("code"),
                         {"id": "empty_tree", "title": "T", "kind": "tree"},
                         {"id": "empty_code", "title": "C", "kind": "code"}]:
                path.write_text(json.dumps(data))
                self.assertEqual(len(load_levels(Path(directory))), 1)
            invalid = [
                {"id": "bad", "title": "B", "kind": "other"},
                {"id": "bad", "title": "B", "kind": "markdown"},
                {"id": "bad", "title": "B", "kind": "markdown", "markdownFile": "../private.md"},
                {**exercise_level("tree"), "kind": "code"},
            ]
            for data in invalid:
                path.write_text(json.dumps(data))
                with self.subTest(data=data), self.assertRaises(ValueError):
                    load_levels(Path(directory))


class FrameworkAPITests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.lifespan = app.router.lifespan_context(app)
        await self.lifespan.__aenter__()

    async def asyncTearDown(self):
        await self.lifespan.__aexit__(None, None, None)

    async def test_proof_interfaces_never_execute_source_or_fake_success(self):
        with patch.object(app.state.adapter.lean, "run_command", side_effect=AssertionError("must not execute")) as lean:
            for kind, suffix, payload in [
                ("tree", "tree/apply", {"targetId": "root", "methodId": "method_a"}),
                ("code", "code/check", {"source": "#eval IO.println 1"}),
            ]:
                level = Level.model_validate(exercise_level(kind))
                app.state.adapter.levels = {level.id: level}
                status, response = await exchange("POST", f"/api/levels/{level.id}/{suffix}", payload)
                self.assertEqual(status, 501)
                self.assertEqual(response["error"]["code"], "PROOF_ENGINE_NOT_CONFIGURED")
                self.assertNotIn("ok", response)
            lean.assert_not_called()

    async def test_unknown_methods_and_extra_commands_are_rejected(self):
        level = Level.model_validate(exercise_level("tree"))
        app.state.adapter.levels = {level.id: level}
        url = f"/api/levels/{level.id}/tree/apply"
        for payload, expected in [({"targetId": "root", "methodId": "unknown"}, 404),
                                  ({"targetId": "root", "methodId": "method_a", "cmd": "arbitrary"}, 422)]:
            status, _ = await exchange("POST", url, payload)
            self.assertEqual(status, expected)
