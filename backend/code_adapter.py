"""Validate proof scripts against the exercise vocabulary before invoking Lean."""
import re
from backend.models import Level, ProofStep
from backend.lean_interface import LeanInterface, LeanBackendError
from backend.lean_session import LeanSession
from backend.tree_adapter import check_tree, diagnostics, goal_data


class InvalidProofCode(ValueError):
    pass


class ReferenceTreeRequired(ValueError):
    pass


def validated_reference(source: Level, steps: list[ProofStep], lean: LeanInterface):
    result = check_tree(source, steps, lean)
    if not result["complete"]:
        raise ReferenceTreeRequired("请先在前置关卡构建并验证完整证明树。")
    return result


def registered_commands(exercise, lines):
    operations = {method.operation: method.maxArguments for method in exercise.methods if method.kind == "tactic"}
    terms = {method.expression for method in exercise.methods if method.kind == "term"}
    commands = []
    # Entire input is checked before Lean starts. Only identifiers separated
    # by spaces/tabs are accepted, then rebuilt from whitelisted tokens.
    for index, text in lines:
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*(?:[ \t]+[A-Za-z][A-Za-z0-9_]*){1,2}", text):
            raise InvalidProofCode(f"第 {index} 行：只填写方法名和一至两个证明名，用空格分隔。无需填写 by 或声明。")
        tokens = text.split()
        if tokens[0] not in operations or any(token not in terms for token in tokens[1:]):
            raise InvalidProofCode(f"第 {index} 行：使用了本关未允许的方法或项。")
        if len(tokens) - 1 > operations[tokens[0]]:
            raise InvalidProofCode(f"第 {index} 行：本关的 {tokens[0]} 后只需要一个证明名。")
        commands.append(" ".join(tokens))
    return commands


def local_commands(methods, lines, propositions):
    """Only local identifiers, application and grouping can occur in a term."""
    allowed = {m.operation or m.id for m in methods if m.kind == "tactic"}
    names = set()
    commands = []
    for index, text in lines:
        def fail(reason):
            raise InvalidProofCode(f"第 {index} 行：{reason}")

        def bind(name):
            if (not re.fullmatch(r"[a-z][A-Za-z0-9_]{0,60}", name)
                    or name in names or name in {"by", "sorry", "admit", "intro", "apply", "exact", "have"}):
                fail("请用小写字母开头的新名字命名证明。")
            names.add(name)
            return f"«{name}»"

        def term(value):
            tokens = value.replace("(", " ( ").replace(")", " ) ").split()
            depth = 0
            parts = []
            if not tokens or len(tokens) > 64:
                fail("请填写简短的证明项。")
            for token in tokens:
                if token == "(":
                    depth += 1
                elif token == ")":
                    if depth == 0 or parts[-1] == "(":
                        fail("请检查证明项的括号。")
                    depth -= 1
                elif token in names:
                    token = f"«{token}»"
                else:
                    fail("证明项只能使用已引入的假设或中间结论。")
                parts.append(token)
            if depth:
                fail("请补全证明项的括号。")
            return " ".join(parts)

        fields = text.split(maxsplit=1)
        if len(fields) != 2 or fields[0] not in allowed:
            fail("每行填写一个本题允许的方法及其参数。")
        op, args = fields
        if op == "intro":
            commands.append("intro " + " ".join(bind(name) for name in args.split()))
        elif op in ("apply", "exact"):
            commands.append(op + " " + term(args))
        elif op == "have":
            left, sep, right = args.partition(":=")
            name, colon, prop = left.partition(":")
            if not sep or (colon and prop.strip() not in propositions):
                fail("用 have hq : Q := hpq hp 保存中间结论，类型可省略。")
            value = term(right)
            annotation = " : " + prop.strip() if colon else ""
            commands.append(f"have {bind(name.strip())}{annotation} := {value}")
        else:
            fail("本题不支持这个方法。")
    return commands


def check_code(source_level: Level, source: str, reference_steps: list[ProofStep], lean: LeanInterface):
    lines = [(index, text.strip()) for index, text in enumerate(source.splitlines(), 1) if text.strip()]
    if not lines or len(lines) > 32:
        raise InvalidProofCode("请填写 1 至 32 行证明代码，每行使用一个本关允许的方法。")
    tree = source_level.tree
    exercise = tree or source_level.code
    context = next(c for c in source_level.contexts if c.id == exercise.contextId)
    methods = tree.methods if tree else exercise.allowedMethods
    if not tree or any(m.introduces for m in methods):
        commands = local_commands(methods, lines, {b.name for b in context.bindings if b.type == "Prop"})
    else:
        commands = registered_commands(tree, lines)
    if tree:
        validated_reference(source_level, reference_steps, lean)
    goal = tree.rootGoal.expression if tree else exercise.goal
    binders = " ".join(f"({binding.name} : {binding.type})" for binding in context.bindings)
    header = f"set_option autoImplicit false\nexample {binders} : {goal} := by\n"
    with LeanSession(lean) as session:
        initial = session.request({"cmd": header + "  sorry"})
        holes = initial.get("sorries", [])
        if len(holes) != 1 or type(holes[0].get("proofState")) is not int:
            raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean 未返回初始代码证明状态。")
        state = holes[0]["proofState"]
        goals = [goal_data(holes[0]["goal"])]
        messages, ok, error_line = [], True, None
        for (line_number, _), command in zip(lines, commands):
            result = session.request({"tactic": command, "proofState": state})
            messages = diagnostics(result)
            if any(message["severity"] == "error" for message in messages):
                ok, error_line = False, line_number
                break
            if type(result.get("proofState")) is not int or not isinstance(result.get("goals"), list):
                raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean 未返回代码证明目标。")
            state = result["proofState"]
            goals = [goal_data(goal) for goal in result["goals"]]
    generated = header + "\n".join("  " + command for command in commands)
    complete = ok and not goals
    if complete:
        result = lean.run_command(generated)
        messages = diagnostics(result)
        if result.get("sorries") or any(message["severity"] == "error" for message in messages):
            raise LeanBackendError("LEAN_PROOF_ERROR", "代码证明未通过 Lean 最终检查。")
    return {"ok": ok, "complete": complete, "goals": goals, "diagnostics": messages,
            "errorLine": error_line}
