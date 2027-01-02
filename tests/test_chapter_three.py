"""End-to-end exercises for the second half of chapter three."""
import unittest

from backend.lean_interface import ROOT, LeanInterface
from backend.level_loader import load_levels
from backend.main import app
from backend.models import ProofStep
from backend.tree_adapter import check_tree
from tests.test_http import exchange


class ChapterThreeTests(unittest.IsolatedAsyncioTestCase):
    def test_drag_paths(self):
        levels = load_levels(ROOT / "levels")
        paths = {
            "5": "intro hpq, intro_hqr hqr, intro_hp hp, apply hqr, apply hpq, exact hp",
            "6": "intro h, intro_hq hq, intro_hp hp, apply h, exact hp, exact hq",
            "7": "intro h, intro_hq hq, apply h, intro_hp hp, exact hq",
            "8": "intro hqr, intro_hpq hpq, intro_hp hp, apply hqr, exact hpq hp",
            "8_2": "intro h, intro_hp hp, apply h, intro_hq hq, exact hp",
        }
        for suffix, path in paths.items():
            with self.subTest(level=suffix):
                level = levels["level_03_" + suffix]
                steps = []
                for i, action in enumerate(path.split(", ")):
                    method, *args = action.split()
                    steps.append(ProofStep(methodId=method, arguments=args, targetId=f"goal_{i}" if i else "root"))
                result = check_tree(level, steps, LeanInterface())
                self.assertTrue(result["complete"], result["diagnostics"])

    def test_reorder_by_forward_application(self):
        level = load_levels(ROOT / "levels")["level_03_6"]
        steps = [
            ProofStep(targetId="root", methodId="intro", arguments=["h"]),
            ProofStep(targetId="goal_1", methodId="intro_hq", arguments=["hq"]),
            ProofStep(targetId="goal_2", methodId="intro_hp", arguments=["hp"]),
            ProofStep(targetId="goal_3", methodId="exact", arguments=["h", "hp", "hq"]),
        ]
        self.assertTrue(check_tree(level, steps, LeanInterface())["complete"])

    async def test_rewrite_intro_tree(self):
        async with app.router.lifespan_context(app):
            path = "/api/levels/level_03_4_1"
            _, level = await exchange("GET", path)
            steps = level["code"]["testReferenceSteps"]
            self.assertFalse(level["code"]["showGuide"])
            for script in ["intro hp\nintro h\nexact h hp", "intro a f\napply f\nexact a"]:
                status, result = await exchange("POST", path + "/code/check", {"source": script, "referenceSteps": steps})
                self.assertEqual(status, 200, result)
                self.assertTrue(result["complete"], result)
            status, _ = await exchange("POST", path + "/code/check", {"source": "intro hp"})
            self.assertEqual(status, 409)

    async def test_six_part_chain(self):
        async with app.router.lifespan_context(app):
            scripts = iter([
                "intro h hp hq\napply h\nexact hq\nexact hp",
                "intro f g\napply f\nintro x\nexact g x x",
                "intro hpq hqr finish hp\nhave hq := hpq hp\nexact finish hq (hqr hq)",
                "intro h hpq hqr\napply h\nintro hp\nhave hq : Q := hpq hp\nexact hqr hq",
            ])
            level_id = "level_03_8"
            kinds = []
            while level_id:
                path = "/api/levels/" + level_id
                _, level = await exchange("GET", path)
                kind = level["kind"]
                kinds.append(kind)
                if kind == "code":
                    self.assertIsNone(level["code"]["referenceLevelId"])
                    status, result = await exchange("POST", path + "/code/check", {"source": next(scripts)})
                    self.assertEqual(status, 200, result)
                    self.assertTrue(result["complete"], result)
                level_id = level[kind]["practiceLevelId"]
            self.assertEqual(kinds, ["tree"] * 2 + ["code"] * 4)

    async def test_local_proof_language(self):
        async with app.router.lifespan_context(app):
            path = "/api/levels/level_03_8_3/code/check"
            for bad in ("intro h\nexact sorry", "intro a a", "have h := by sorry", "intro a\nexact (a",
                        "intro x\nexact x; skip", "intro sorry", "exact hp"):
                status, _ = await exchange("POST", path, {"source": bad})
                self.assertEqual(status, 422, bad)
            _, partial = await exchange("POST", path, {"source": "intro h hp hq\napply h"})
            self.assertEqual([g["expression"] for g in partial["goals"]], ["Q", "P"])
            _, wrong = await exchange("POST", path, {"source": "intro h hp hq\nexact h hp hq"})
            self.assertEqual(wrong["errorLine"], 2)
