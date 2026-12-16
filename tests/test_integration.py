"""All positive/type-error assertions below run the actual Lean REPL."""

from concurrent.futures import ThreadPoolExecutor
import unittest

from backend.lean_interface import ROOT, LeanBackendError, LeanInterface
from backend.level_loader import load_levels
from backend.logic_adapter import LogicAdapter, UnknownModuleError
from backend.models import CheckRequest, Context, GameModule, Level


class RealLeanTests(unittest.TestCase):
    def setUp(self):
        self.lean = LeanInterface()
        self.levels = load_levels(ROOT / "tests" / "fixtures")
        self.adapter = LogicAdapter(self.levels, self.lean)

    def check(self, module_id):
        return self.adapter.check(CheckRequest(levelId="level_01", moduleId=module_id))

    def test_all_configured_modules(self):
        expected = {
            "nat": "Type", "abstract_a": "Type", "nat_x": "Nat",
            "abstract_x": "a", "prop": "Type", "proposition_p": "Prop", "proof_hp": "P",
        }
        for module_id, inferred_type in expected.items():
            with self.subTest(module_id=module_id):
                result = self.check(module_id)
                self.assertTrue(result.ok)
                self.assertEqual(result.inferredType, inferred_type)
                self.assertTrue(result.diagnostics)

    def test_same_name_different_contexts_in_parallel(self):
        with ThreadPoolExecutor(max_workers=2) as executor:
            nat, abstract = list(executor.map(self.check, ["nat_x", "abstract_x"]))
        self.assertEqual(nat.inferredType, "Nat")
        self.assertEqual(abstract.inferredType, "a")
        self.assertNotEqual(nat.contextId, abstract.contextId)

    def test_configured_type_is_not_used_as_result(self):
        level = self.levels["level_01"]
        module = level.modules[0].model_copy(update={"type": "DeliberatelyWrong"})
        self.adapter.levels = {level.id: level.model_copy(update={"modules": [module]})}
        result = self.check(module.id)
        self.assertTrue(result.ok)
        self.assertEqual(result.inferredType, "Type")

    def test_undeclared_target_reports_real_error(self):
        level = self.levels["level_01"]
        module = level.modules[0].model_copy(update={"checkTarget": "missingTerm"})
        self.adapter.levels = {level.id: level.model_copy(update={"modules": [module]})}
        result = self.check(module.id)
        self.assertFalse(result.ok)
        self.assertIsNone(result.inferredType)
        self.assertTrue(any(d.severity == "error" for d in result.diagnostics))

    def test_invalid_context_not_ignored(self):
        level = Level(
            id="invalid_context", title="Internal test",
            contexts=[Context(id="bad", bindings=[{"name": "x", "type": "MissingType"}])],
            modules=[GameModule(id="nat", name="Nat", expression="Nat", type="Type",
                                category="type", contextId="bad", checkTarget="Nat")],
        )
        result = LogicAdapter({level.id: level}, self.lean).check(
            CheckRequest(levelId=level.id, moduleId="nat")
        )
        self.assertFalse(result.ok)
        self.assertIsNone(result.inferredType)

    def test_actual_type_mismatch(self):
        response = self.lean.run_command("#check (0 : Prop)")
        self.assertTrue(any(m["severity"] == "error" for m in response["messages"]))

    def test_tutorial_card_types_match_real_lean_in_their_context(self):
        level = load_levels(ROOT / "levels")["level_01"]
        bindings = level.contexts[0].bindings
        declarations = "\n".join(f"variable ({binding.name} : {binding.type})" for binding in bindings)
        commands = "\n".join(f"#check {card.checkTarget}" for card in level.tutorial.cards)
        response = self.lean.run_command(declarations + "\n" + commands)
        self.assertFalse(any(m["severity"] == "error" for m in response["messages"]))
        self.assertEqual([m["data"] for m in response["messages"] if m["severity"] == "info"],
                         ["Type : Type 1", "Nat : Type", "Prop : Type", "a : Nat", "p : Prop"])

    def test_proof_introduction_uses_real_lean_propositions_and_proofs(self):
        level = load_levels(ROOT / "levels")["level_02"]
        declarations = "\n".join(f"variable ({b.name} : {b.type})" for b in level.contexts[0].bindings)
        commands = "\n".join(f"#check {card.checkTarget}" for card in level.introduction.cards if card.category != "operation")
        result = self.lean.run_command(declarations + "\n" + commands)
        self.assertFalse(any(message["severity"] == "error" for message in result["messages"]))
        self.assertEqual([message["data"] for message in result["messages"] if message["severity"] == "info"],
                         ["Prop : Type", "P : Prop", "Q : Prop", "hp : P", "P → Q : Prop", "h : P → Q"])

    def test_original_example_n(self):
        response = self.lean.run_command("variable (n : Nat)\n#check n")
        self.assertTrue(any(m["severity"] == "info" and m["data"] == "n : Nat"
                            for m in response["messages"]))

    def test_context_does_not_leak_between_commands(self):
        self.lean.run_command("variable (x : Nat)\n#check x")
        response = self.lean.run_command("#check x")
        self.assertTrue(any(m["severity"] == "error" for m in response["messages"]))

    def test_unknown_ids_rejected(self):
        for level_id, module_id in [("missing", "nat"), ("level_01", "missing")]:
            with self.subTest(level=level_id, module=module_id):
                with self.assertRaises(UnknownModuleError):
                    self.adapter.check(CheckRequest(levelId=level_id, moduleId=module_id))

    def test_changed_real_diagnostic_format_is_not_guessed(self):
        class DamagedDiagnosticTransport(LeanInterface):
            def run_command(self, command):
                response = super().run_command(command)
                for message in response.get("messages", []):
                    if message["severity"] == "info":
                        message["data"] = "damaged diagnostic text"
                return response

        adapter = LogicAdapter(self.levels, DamagedDiagnosticTransport())
        with self.assertRaises(LeanBackendError) as caught:
            adapter.check(CheckRequest(levelId="level_01", moduleId="nat"))
        self.assertEqual(caught.exception.code, "LEAN_PARSE_ERROR")


if __name__ == "__main__":
    unittest.main()

