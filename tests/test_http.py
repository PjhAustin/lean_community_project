"""Exercise HTTP/JSON ASGI requests through the actual app and Lean backend.

Uses the ASGI protocol directly, avoiding an extra HTTP testing dependency.
The local Uvicorn listener is also checked manually using the README command.
"""

import asyncio
import json
import unittest
from unittest.mock import patch

from backend.lean_interface import LeanBackendError
from backend.main import app
from backend.level_loader import load_levels
from backend.lean_interface import ROOT


async def exchange(method: str, path: str, payload: dict | None = None):
    incoming = asyncio.Queue()
    await incoming.put({"type": "http.request", "body": json.dumps(payload).encode(), "more_body": False})
    outgoing = []
    scope = {
        "type": "http", "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1", "method": method, "scheme": "http",
        "path": path, "raw_path": path.encode(), "query_string": b"",
        "root_path": "", "headers": [(b"content-type", b"application/json")],
        "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 40000),
    }

    async def send(message):
        outgoing.append(message)

    await app(scope, incoming.get, send)
    status = next(message["status"] for message in outgoing if message["type"] == "http.response.start")
    body = b"".join(message.get("body", b"") for message in outgoing if message["type"] == "http.response.body")
    try:
        return status, json.loads(body)
    except ValueError:
        return status, body.decode()


async def post(payload: dict) -> tuple[int, dict]:
    return await exchange("POST", "/api/check", payload)


class HTTPTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.lifespan = app.router.lifespan_context(app)
        await self.lifespan.__aenter__()

    async def asyncTearDown(self):
        await self.lifespan.__aexit__(None, None, None)

    async def test_real_check(self):
        app.state.adapter.levels = load_levels(ROOT / "tests" / "fixtures")
        status, body = await post({"levelId": "level_01", "moduleId": "abstract_x"})
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["inferredType"], "a")
        self.assertEqual(body["contextId"], "abstract_x")

    async def test_reject_raw_lean_and_unknown_modules(self):
        status, _ = await post({"levelId": "level_01_1", "moduleId": "nat", "cmd": "#check Nat"})
        self.assertEqual(status, 422)
        status, body = await post({"levelId": "level_01_1", "moduleId": "unknown"})
        self.assertEqual(status, 404)
        self.assertEqual(body["error"]["code"], "UNKNOWN_MODULE")

    async def test_transport_failures_are_explicit(self):
        app.state.adapter.levels = load_levels(ROOT / "tests" / "fixtures")
        for code, expected_status in [("LEAN_UNAVAILABLE", 503), ("LEAN_TIMEOUT", 504), ("LEAN_PROTOCOL_ERROR", 502)]:
            with self.subTest(code=code), patch.object(
                app.state.adapter.lean, "run_command", side_effect=LeanBackendError(code, "injected transport failure")
            ):
                status, body = await post({"levelId": "level_01", "moduleId": "nat"})
                self.assertEqual(status, expected_status)
                self.assertEqual(body["error"]["code"], code)
                self.assertNotIn("inferredType", body)

    async def test_lesson_and_color_configuration(self):
        status, level = await exchange("GET", "/api/levels/level_01_1")
        self.assertEqual(status, 200)
        self.assertEqual(level["kind"], "tutorial")
        self.assertEqual(level["modules"], [])
        self.assertEqual([page["flipIds"] for page in level["tutorial"]["pages"]],
                         [["type", "nat", "prop"], ["term_a", "term_p"]])
        self.assertEqual(level["tutorial"]["nextLevelId"], "level_01_2")
        status, content = await exchange("GET", "/api/levels/level_01_1/content")
        self.assertEqual(status, 404)
        status, colors = await exchange("GET", "/api/colors")
        self.assertEqual(status, 200)
        self.assertEqual(colors["typeColors"]["nat"], "#DBEAFE")
        self.assertEqual(colors["categoryColors"]["proof"], "#E4DAFA")
        status, _ = await exchange("GET", "/api/levels/missing")
        self.assertEqual(status, 404)

    async def test_second_level_introduces_a_proposition_and_its_proof(self):
        status, level = await exchange("GET", "/api/levels/level_01_2")
        self.assertEqual(status, 200)
        self.assertEqual(level["kind"], "tutorial")
        self.assertIsNone(level["tree"])
        self.assertIsNone(level["code"])
        tutorial = level["tutorial"]
        self.assertEqual([p["flipIds"] for p in tutorial["pages"]], [["proposition_p"], ["proof_h"]])
        self.assertEqual(tutorial["questions"], [])
        self.assertEqual(tutorial["nextLevelId"], "level_01_3")
        self.assertEqual(tutorial["pages"][-1]["buttonLabel"], "进入下一关")

    async def test_implication_then_exact_application(self):
        for key in ("level_02_1", "level_02_2"):
            status, _ = await exchange("GET", f"/api/levels/{key}/introduction")
            self.assertEqual(status, 200)
        status, lesson = await exchange("GET", "/api/levels/level_02_1")
        self.assertEqual(status, 200)
        self.assertEqual(lesson["kind"], "tutorial")
        self.assertEqual(len(lesson["tutorial"]["pages"]), 3)
        self.assertEqual(lesson["tutorial"]["nextLevelId"], "level_02_2")
        path = "/api/levels/level_02_2"
        status, exercise = await exchange("GET", path)
        self.assertEqual(status, 200)
        self.assertEqual(exercise["kind"], "tree")
        self.assertIsNone(exercise["introduction"])
        self.assertEqual([s["advance"] for s in exercise["tree"]["guide"]],
                         ["next", "next", "next", "drop_exact", "drop_h", "drop_hp"])
        methods = exercise["tree"]["methods"]
        self.assertEqual([m["id"] for m in methods], ["exact", "h", "hp"])
        self.assertEqual(methods[0]["initialArguments"], 2)
        status, state = await exchange("GET", path + "/tree/state")
        self.assertEqual(status, 200)
        goal = state["nodes"][0]
        self.assertEqual(goal["expression"], "Q")
        self.assertIn("h : P → Q", goal["context"])
        self.assertIn("hp : P", goal["context"])
        step = {"targetId": goal["id"], "methodId": "exact", "arguments": ["h", "hp"], "steps": []}
        status, wrong = await exchange("POST", path + "/tree/apply", {**step, "arguments": ["hp", "h"]})
        self.assertEqual(status, 200)
        self.assertFalse(wrong["complete"])
        self.assertFalse(wrong["ok"])
        status, result = await exchange("POST", path + "/tree/apply", step)
        self.assertEqual(status, 200)
        self.assertTrue(result["complete"])
        self.assertEqual(len(result["steps"]), 1)
        self.assertIn("exact h hp", result["source"])
        self.assertNotIn("sorry", result["source"])

    async def test_hypotheses_and_goals_tutorial(self):
        status, level = await exchange("GET", "/api/levels/level_01_3")
        self.assertEqual(status, 200)
        self.assertEqual(level["kind"], "tutorial")
        tutorial = level["tutorial"]
        self.assertEqual([p["flipIds"] for p in tutorial["pages"]], [["hypothesis"], ["goal"]])
        expressions = {card["id"]: card["expression"] for card in tutorial["cards"]}
        self.assertEqual([expressions[i] for i in tutorial["pages"][1]["visibleIds"]],
                         ["P : Prop", "h : P", "⊢ P"])
        self.assertEqual(tutorial["questions"], [])
        self.assertEqual(tutorial["nextLevelId"], "level_01_4")
        self.assertEqual(tutorial["pages"][-1]["buttonLabel"], "进入下一关")
        status, introduction = await exchange("GET", "/api/levels/level_01_3/introduction")
        self.assertEqual(status, 200)
        self.assertIn("已知条件与证明目标", introduction)

    async def test_exact_in_one_step(self):
        path = "/api/levels/level_01_4"
        status, state = await exchange("GET", path + "/tree/state")
        self.assertEqual(status, 200)
        goal = state["nodes"][0]
        self.assertEqual(goal["expression"], "P")
        self.assertIn("h : P", goal["context"])
        step = {"targetId": goal["id"], "methodId": "exact", "arguments": ["h"], "steps": []}
        status, _ = await exchange("POST", path + "/tree/apply", {**step, "arguments": ["h", "h"]})
        self.assertEqual(status, 422)
        status, result = await exchange("POST", path + "/tree/apply", step)
        self.assertEqual(status, 200)
        self.assertTrue(result["complete"])
        self.assertEqual(len(result["steps"]), 1)
        self.assertIn("exact h", result["source"])
        self.assertNotIn("sorry", result["source"])

    async def test_serves_frontend_assets(self):
        status, page = await exchange("GET", "/")
        self.assertEqual(status, 200, "Build the frontend before running the full test suite")
        self.assertIn('src="/assets/main.js"', page)
        status, script = await exchange("GET", "/assets/main.js")
        self.assertEqual(status, 200)
        self.assertIn("getLevel", script)
        status, css = await exchange("GET", "/styles/main.css")
        self.assertEqual(status, 200)
        self.assertIn("--color-text", css)

    async def test_implication_as_goal(self):
        path = "/api/levels/level_03_1"
        status, intro = await exchange("GET", path + "/introduction")
        self.assertEqual(status, 200)
        self.assertIn("重新认识蕴含", intro)
        status, level = await exchange("GET", path)
        self.assertEqual(status, 200)
        pages = level["introduction"]["pages"]
        self.assertEqual([p["flipIds"] for p in pages], [[], ["implication"], ["proof_hp", "proof_h"], []])
        status, state = await exchange("GET", path + "/tree/state")
        self.assertEqual(status, 200)
        goal = state["nodes"][0]
        self.assertEqual(goal["expression"], "P → Q")
        self.assertIn("h : P → Q", goal["context"])
        self.assertNotIn("hp :", goal["context"])
        status, result = await exchange("POST", path + "/tree/apply", {
            "targetId": goal["id"], "methodId": "exact", "arguments": ["h"], "steps": [],
        })
        self.assertEqual(status, 200)
        self.assertTrue(result["complete"])
        self.assertNotIn("sorry", result["source"])

    async def test_chapters_and_markdown_introduction(self):
        status, catalog = await exchange("GET", "/api/chapters")
        self.assertEqual(status, 200)
        self.assertEqual(len(catalog["chapters"]), 9)
        second = catalog["chapters"][1]["nodes"]
        self.assertEqual([(n["id"], n["label"], n["prerequisites"]) for n in second],
                         [("level_02_1", "2.1", []), ("level_02_2", "2.2", ["level_02_1"])])
        first = catalog["chapters"][2]["nodes"][0]
        self.assertEqual((first["id"], first["label"], first["prerequisites"]), ("level_03_1", "3.1", []))
        practice = catalog["chapters"][2]["nodes"][1]
        self.assertEqual((practice["id"], practice["label"]), ("level_03_1_1", "3.1.1"))
        self.assertEqual(practice["prerequisites"], [first["id"]])
        self.assertEqual(practice["rightOf"], first["id"])
        intro = catalog["chapters"][2]["nodes"][2]
        self.assertEqual((intro["id"], intro["label"]), ("level_03_2", "3.2"))
        self.assertEqual(intro["prerequisites"], [first["id"]])
        rule = next(n for n in catalog["chapters"][2]["nodes"] if n["label"] == "3.4")
        self.assertEqual(rule["id"], "level_03_4")
        self.assertEqual(rule["prerequisites"], ["level_03_3"])
        self.assertEqual(catalog["completedLevelIds"], ["level_01_1"])
        self.assertEqual([n["id"] for n in catalog["chapters"][0]["nodes"]], ["level_01_1", "level_01_2", "level_01_3", "level_01_4", "level_01_4_1"])
        code = catalog["chapters"][0]["nodes"][4]
        self.assertEqual((code["label"], code["rightOf"], code["prerequisites"]), ("1.4.1", "level_01_4", ["level_01_4"]))
        self.assertEqual(catalog["chapters"][0]["nodes"][3]["prerequisites"], ["level_01_3"])
        self.assertEqual(catalog["chapters"][0]["nodes"][0]["prerequisites"], [])
        self.assertEqual(catalog["chapters"][0]["nodes"][1]["prerequisites"], ["level_01_1"])
        self.assertEqual(catalog["chapters"][0]["nodes"][2]["prerequisites"], ["level_01_2"])
        status, introduction = await exchange("GET", "/api/levels/level_01_1/introduction")
        self.assertEqual(status, 200)
        self.assertIn("# 认识类型与项", introduction)
        self.assertIn("Type", introduction)
        status, _ = await exchange("GET", "/api/levels/missing/introduction")
        self.assertEqual(status, 404)

    async def test_atlas_configuration(self):
        status, atlas = await exchange("GET", "/api/atlas")
        self.assertEqual(status, 200)
        self.assertEqual(atlas["groups"][0]["label"], "Type")
        self.assertEqual([entry["label"] for entry in atlas["groups"][0]["entries"]], ["Nat", "Prop"])


if __name__ == "__main__":
    unittest.main()

