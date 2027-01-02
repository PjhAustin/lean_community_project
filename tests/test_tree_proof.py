import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from backend.lean_interface import ROOT, LeanInterface, LeanBackendError
from backend.lean_session import LeanSession
from backend.level_loader import load_levels
from backend.models import ProofStep
from backend.tree_adapter import check_tree, InvalidTreeAction
from backend.main import app
from tests.test_http import exchange


def step(method, args, target="root"):
    return ProofStep(targetId=target, methodId=method, arguments=args)


class RealTreeTests(unittest.TestCase):
    def setUp(self):
        self.level = load_levels(ROOT / "tests/fixtures/proof/levels")["level_02"]
        self.lean = LeanInterface()

    def test_intro_adds_a_local_proof_only_after_lean_accepts_it(self):
        level = load_levels(ROOT / "levels")["level_03_2"]
        intro = step("intro", ["hp"])
        premature = check_tree(level, [step("exact", ["hp"])], self.lean)
        self.assertFalse(premature["ok"])
        self.assertEqual(premature["nodes"][0]["context"], "P : Prop")
        self.assertEqual(premature["nodes"][0]["expression"], "P → P")
        partial = check_tree(level, [intro], self.lean)
        self.assertTrue(partial["ok"])
        self.assertFalse(partial["complete"])
        goal, = [node for node in partial["nodes"] if node["open"]]
        self.assertEqual(goal["context"], "P : Prop\nhp : P")
        self.assertEqual(goal["expression"], "P")
        self.assertEqual(partial["nodes"][0]["context"], "P : Prop")
        result = check_tree(level, [intro, step("exact", ["hp"], goal["id"])], self.lean)
        self.assertTrue(result["complete"])
        self.assertTrue(result["source"].endswith("by\n  intro hp\n  exact hp"))
        for args in ([], ["P"], ["other"], ["hp", "hp"]):
            with self.subTest(args=args), self.assertRaises(InvalidTreeAction):
                check_tree(level, [step("intro", args)], self.lean)

    def test_consecutive_intros_and_choice_of_proof(self):
        levels = load_levels(ROOT / "levels")
        first = levels["level_03_3"]
        second = levels[first.tree.practiceLevelId]
        self.assertEqual(sum(s.advance == "drop_intro" for s in first.tree.guide), 2)
        self.assertFalse(second.tree.guide)
        for level, goal, answer, wrong in [(first, "P", "hp", "hq"), (second, "Q", "hq", "hp")]:
            with self.subTest(level=level.id):
                steps = [step("intro", ["hp"]), step("intro_q", ["hq"], "goal_1")]
                result = check_tree(level, [*steps, step("exact", [answer], "goal_2")], self.lean)
                self.assertTrue(result["complete"])
                self.assertEqual([n["expression"] for n in result["nodes"]],
                                 [f"P → Q → {goal}", f"Q → {goal}", goal])
                self.assertEqual(result["nodes"][1]["context"], "P Q : Prop\nhp : P")
                self.assertEqual(result["nodes"][2]["context"], "P Q : Prop\nhp : P\nhq : Q")
                self.assertFalse(check_tree(level, [*steps, step("exact", [wrong], "goal_2")], self.lean)["ok"])
                with self.assertRaises(InvalidTreeAction):
                    check_tree(level, [step("intro_q", ["hq"])], self.lean)
        self.assertFalse(check_tree(first, [steps[0], step("exact", ["hp"], "goal_1")], self.lean)["ok"])
        for example in second.tree.completionNote.split("```lean\n")[1:]:
            checked = self.lean.run_command(example.split("```")[0])
            self.assertIn("env", checked)
            self.assertFalse(any(m["severity"] == "error" for m in checked.get("messages", [])))

    def test_implication_as_a_hypothesis(self):
        levels = load_levels(ROOT / "levels")
        first = levels["level_03_4"]
        practice = levels[first.tree.practiceLevelId]
        self.assertFalse(practice.tree.guide)
        direct = check_tree(first, [step("intro", ["h"]), step("exact", ["h"], "goal_1")], self.lean)
        self.assertTrue(direct["complete"])
        self.assertEqual(direct["nodes"][1]["context"], "P Q : Prop\nh : P → Q")
        self.assertEqual(direct["nodes"][1]["expression"], "P → Q")

        prefix = [step("intro", ["hp"]), step("intro_h", ["h"], "goal_1")]
        wrong = check_tree(practice, [*prefix, step("exact", ["h"], "goal_2")], self.lean)
        self.assertFalse(wrong["ok"])
        self.assertEqual(wrong["nodes"][2]["expression"], "Q")
        self.assertEqual(wrong["nodes"][2]["context"], "P Q : Prop\nhp : P\nh : P → Q")
        for suffix in ([step("exact", ["h", "hp"], "goal_2")],
                       [step("apply", ["h"], "goal_2"), step("exact", ["hp"], "goal_3")]):
            result = check_tree(practice, prefix + suffix, self.lean)
            self.assertTrue(result["complete"])
            self.assertNotIn("sorry", result["source"])
            self.assertEqual(result["nodes"][1]["expression"], "(P → Q) → Q")
            if len(suffix) == 2:
                self.assertEqual(result["nodes"][3]["expression"], "P")

    def test_initial_context_and_apply_subgoal(self):
        initial = check_tree(self.level, [], self.lean)
        self.assertFalse(initial["complete"])
        self.assertEqual(initial["nodes"][0]["expression"], "Q")
        self.assertIn("h : P → Q", initial["nodes"][0]["context"])
        partial = check_tree(self.level, [step("apply", ["h"])], self.lean)
        self.assertTrue(partial["ok"])
        self.assertFalse(partial["complete"])
        self.assertEqual(partial["nodes"][1]["expression"], "P")
        self.assertEqual(partial["nodes"][1]["parentId"], "root")

    def test_both_proof_paths_and_apply_two_slots(self):
        paths = [[step("exact", ["h", "hp"])], [step("apply", ["h", "hp"])],
                 [step("apply", ["h"]), step("apply", ["hp"], "goal_1")],
                 [step("apply", ["h"]), step("exact", ["hp"], "goal_1")]]
        for steps in paths:
            with self.subTest(steps=steps), patch.object(self.lean, "run_command", wraps=self.lean.run_command) as final_check:
                result = check_tree(self.level, steps, self.lean)
                self.assertTrue(result["ok"])
                self.assertTrue(result["complete"])
                final_check.assert_called_once_with(result["source"])
                self.assertNotIn("sorry", result["source"])
        self.assertIn("exact h hp", check_tree(self.level, paths[0], self.lean)["source"])

    def test_incorrect_terms_remain_unproven(self):
        for args in [["h"], ["hp"], ["hp", "h"]]:
            with self.subTest(args=args):
                result = check_tree(self.level, [step("exact", args)], self.lean)
                self.assertFalse(result["ok"])
                self.assertFalse(result["complete"])
                self.assertEqual(result["steps"], [])
                self.assertEqual(len(result["nodes"]), 1)
                self.assertTrue(any(d["severity"] == "error" for d in result["diagnostics"]))

    def test_unknown_methods_arguments_and_stale_targets_rejected(self):
        for steps in [[step("unknown", ["hp"])], [step("exact", ["P"])],
                      [step("exact", [])], [step("exact", ["hp"], "missing")],
                      [step("exact", ["h", "hp"]), step("exact", ["hp"])]]:
            with self.subTest(steps=steps), self.assertRaises(InvalidTreeAction):
                check_tree(self.level, steps, self.lean)

    def test_session_timeout_is_explicit(self):
        lean = LeanInterface(timeout=0.1)
        with patch.object(lean, "_launch_configuration", return_value=(
            [sys.executable, "-c", "import time; time.sleep(30)"], Path.cwd(), dict(os.environ)
        )):
            with self.assertRaises(LeanBackendError) as caught:
                with LeanSession(lean) as session:
                    session.request({"cmd": "#check Nat"})
            self.assertEqual(caught.exception.code, "LEAN_TIMEOUT")
            self.assertIsNotNone(session.process.poll())


class TreeHTTPTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_tree_endpoints_and_stateless_replay(self):
        async with app.router.lifespan_context(app):
            app.state.adapter.levels = load_levels(ROOT / "tests/fixtures/proof/levels")
            url = "/api/levels/level_02/tree"
            status, initial = await exchange("GET", url + "/state")
            self.assertEqual(status, 200)
            self.assertEqual(initial["nodes"][0]["expression"], "Q")
            status, partial = await exchange("POST", url + "/apply", step("apply", ["h"]).model_dump())
            self.assertEqual(status, 200)
            body = {**step("exact", ["hp"], "goal_1").model_dump(), "steps": partial["steps"]}
            status, final = await exchange("POST", url + "/apply", body)
            self.assertEqual(status, 200)
            self.assertTrue(final["complete"])
            self.assertNotIn("steps", final["steps"][-1])
            status, _ = await exchange("POST", url + "/apply", {**body, "cmd": "arbitrary"})
            self.assertEqual(status, 422)
            status, state = await exchange("GET", url + "/state")
            self.assertFalse(state["complete"])
