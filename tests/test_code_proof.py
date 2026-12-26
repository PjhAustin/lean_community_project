import unittest
from unittest.mock import patch
from backend.lean_interface import ROOT, LeanInterface
from backend.level_loader import load_levels
from backend.models import ProofStep
from backend.code_adapter import check_code, InvalidProofCode, ReferenceTreeRequired
from backend.main import app
from tests.test_http import exchange


REFERENCE = [ProofStep(targetId="root", methodId="exact", arguments=["h", "hp"])]


class RealCodeTests(unittest.TestCase):
    def setUp(self):
        self.level = load_levels(ROOT / "tests/fixtures/proof/levels")["level_02"]
        self.lean = LeanInterface()

    def test_two_proofs_and_partial_goal(self):
        for source in ["exact h hp", "apply h\nexact hp", "apply h hp"]:
            with self.subTest(source=source):
                result = check_code(self.level, source, REFERENCE, self.lean)
                self.assertTrue(result["complete"])
                self.assertTrue(result["ok"])
                self.assertEqual(result["goals"], [])
        partial = check_code(self.level, "apply h", REFERENCE, self.lean)
        self.assertTrue(partial["ok"])
        self.assertFalse(partial["complete"])
        self.assertEqual(partial["goals"][0]["expression"], "P")

    def test_real_lean_errors_and_line_numbers(self):
        result = check_code(self.level, "\nexact h", REFERENCE, self.lean)
        self.assertFalse(result["ok"])
        self.assertEqual(result["errorLine"], 2)
        self.assertEqual(result["goals"][0]["expression"], "Q")
        self.assertIn("Type mismatch", result["diagnostics"][0]["data"])
        result = check_code(self.level, "exact h hp\nexact hp", REFERENCE, self.lean)
        self.assertFalse(result["complete"])
        self.assertFalse(result["ok"])
        self.assertEqual(result["errorLine"], 2)

    def test_forbidden_language_rejected_before_starting_lean(self):
        with patch.object(self.lean, "_launch_configuration", side_effect=AssertionError("must not launch")):
            for source in ["", "by\nexact h hp", "#eval IO.println 1", "import Lean", "exact (h hp)",
                           "exact h hp; run_tac pure ()", "exact P", "apply h -- comment", "exact h hp hp"]:
                with self.subTest(source=source), self.assertRaises(InvalidProofCode):
                    check_code(self.level, source, REFERENCE, self.lean)

    def test_reference_must_be_a_complete_proof(self):
        with self.assertRaises(ReferenceTreeRequired):
            check_code(self.level, "exact h hp", [], self.lean)


class CodeHTTPTests(unittest.IsolatedAsyncioTestCase):
    async def test_first_code_lesson_and_temporary_access(self):
        async with app.router.lifespan_context(app):
            path = "/api/levels/level_01_4_1"
            status, source = await exchange("GET", "/api/levels/level_01_4")
            self.assertEqual(source["tree"]["nextLevelId"], "level_01_4_1")
            app.state.catalog = app.state.catalog.model_copy(update={"unlockAll": True})
            status, level = await exchange("GET", path)
            self.assertEqual(status, 200)
            code = level["code"]
            self.assertTrue(code["showGuide"])
            self.assertEqual(code["starterCode"], "")
            self.assertEqual(code["referenceLevelId"], source["id"])
            self.assertEqual([m["id"] for m in code["allowedMethods"]], ["exact", "h"])
            steps = code["testReferenceSteps"]
            status, ref = await exchange("POST", path + "/code/reference", {"steps": steps})
            self.assertEqual(status, 200)
            self.assertTrue(ref["state"]["complete"])
            self.assertEqual(ref["initial"]["nodes"][0]["expression"], "P")
            self.assertIn("h : P", ref["initial"]["nodes"][0]["context"])
            for invalid in ("apply h", "exact hp", "exact h h"):
                status, _ = await exchange("POST", path + "/code/check", {"source": invalid, "referenceSteps": steps})
                self.assertEqual(status, 422)
            app.state.catalog = app.state.catalog.model_copy(update={"unlockAll": False})
            status, normal = await exchange("GET", path)
            self.assertEqual(normal["code"]["testReferenceSteps"], [])
            status, result = await exchange("POST", path + "/code/check", {"source": "exact h", "referenceSteps": steps})
            self.assertEqual(status, 200)
            self.assertTrue(result["complete"])
            self.assertEqual(result["goals"], [])

    async def test_implication_tree_to_code(self):
        async with app.router.lifespan_context(app):
            tree = "/api/levels/level_03_1"
            code = "/api/levels/level_03_1_1"
            status, source = await exchange("GET", tree)
            self.assertEqual(status, 200)
            self.assertEqual(source["tree"]["nextLevelId"], "level_03_1_1")
            status, level = await exchange("GET", code)
            self.assertEqual(status, 200)
            self.assertEqual(level["code"]["referenceLevelId"], source["id"])
            self.assertEqual(level["code"]["starterCode"], "")
            examples = {m["id"]: m["codeExamples"] for m in level["code"]["allowedMethods"]}
            self.assertEqual(examples, {"apply": ["apply h"], "exact": ["exact h"], "h": ["h : P → Q"]})
            status, _ = await exchange("POST", code + "/code/reference", {"steps": []})
            self.assertEqual(status, 409)
            for method in ("exact", "apply"):
                status, proof = await exchange("POST", tree + "/tree/apply", {
                    "targetId": "root", "methodId": method, "arguments": ["h"], "steps": [],
                })
                self.assertEqual(status, 200)
                self.assertTrue(proof["complete"])
                steps = proof["steps"]
                status, ref = await exchange("POST", code + "/code/reference", {"steps": steps})
                self.assertEqual(status, 200)
                self.assertEqual(ref["state"]["steps"], steps)
                self.assertEqual(ref["initial"]["nodes"][0]["expression"], "P → Q")
                status, result = await exchange("POST", code + "/code/check", {
                    "source": method + " h", "referenceSteps": steps,
                })
                self.assertEqual(status, 200)
                self.assertTrue(result["complete"])
                self.assertEqual(result["goals"], [])
            status, _ = await exchange("POST", code + "/code/check", {
                "source": "exact hp", "referenceSteps": steps,
            })
            self.assertEqual(status, 422)

    async def test_reference_metadata_and_actual_info(self):
        async with app.router.lifespan_context(app):
            app.state.adapter.levels = load_levels(ROOT / "tests/fixtures/proof/levels")
            status, level = await exchange("GET", "/api/levels/level_02_1")
            self.assertEqual(status, 200)
            self.assertEqual(level["code"]["referenceLevelId"], "level_02")
            self.assertEqual(level["code"]["starterCode"], "")
            self.assertEqual([m["id"] for m in level["code"]["allowedMethods"]], ["apply", "exact", "h", "hp"])
            self.assertTrue(all(m["codeExamples"] for m in level["code"]["allowedMethods"]))
            steps = [step.model_dump() for step in REFERENCE]
            status, reference = await exchange("POST", "/api/levels/level_02_1/code/reference", {"steps": steps})
            self.assertEqual(status, 200)
            self.assertTrue(reference["state"]["complete"])
            self.assertFalse(reference["initial"]["complete"])
            status, result = await exchange("POST", "/api/levels/level_02_1/code/check", {"source": "apply h", "referenceSteps": steps})
            self.assertEqual(status, 200)
            self.assertEqual(result["goals"][0]["expression"], "P")

    async def test_missing_reference_and_arbitrary_source_are_not_executed(self):
        async with app.router.lifespan_context(app):
            app.state.adapter.levels = load_levels(ROOT / "tests/fixtures/proof/levels")
            status, _ = await exchange("POST", "/api/levels/level_02_1/code/reference", {"steps": []})
            self.assertEqual(status, 409)
            status, result = await exchange("POST", "/api/levels/level_02_1/code/check", {"source": "#eval 1"})
            self.assertEqual(status, 422)
            self.assertEqual(result["error"]["code"], "INVALID_PROOF_CODE")
