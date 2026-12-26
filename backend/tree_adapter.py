"""Translate method/term IDs only; Lean determines all goals and validity."""
from backend.lean_interface import LeanBackendError, LeanInterface
from backend.lean_session import LeanSession
from backend.models import Level, ProofStep


class InvalidTreeAction(ValueError):
    pass


def goal_data(text):
    if not isinstance(text, str) or "⊢" not in text:
        raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean 未返回可识别的目标。")
    context, _, expression = text.rpartition("⊢")
    return {"context": context.strip(), "expression": expression.strip()}


def diagnostics(response):
    messages = response.get("messages", [])
    if not isinstance(messages, list) or any(not isinstance(m, dict) or not isinstance(m.get("data"), str) for m in messages):
        raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean 诊断格式无效。")
    result = [{"severity": m.get("severity"), "data": m["data"]} for m in messages]
    if "message" in response:
        result.append({"severity": "error", "data": str(response["message"])})
    return result


def check_tree(level: Level, steps: list[ProofStep], lean: LeanInterface) -> dict:
    exercise = level.tree
    if exercise is None or exercise.engine != "lean":
        raise InvalidTreeAction("证明执行器尚未配置。")
    methods = {m.id: m for m in exercise.methods}
    commands = []
    # Match the sequence of preset names shown in the method book.
    intro_names = iter(m.introduces for m in exercise.methods if m.operation == "intro")
    # Only registered tactic and term IDs become code; never caller source.
    for step in steps:
        method = methods.get(step.methodId)
        if method and method.operation == "intro":
            if not method.introduces or step.arguments != [method.introduces] or next(intro_names, None) != method.introduces:
                raise InvalidTreeAction("请使用本关指定的假设名。")
            commands.append("intro " + method.introduces)
            continue
        if method is None or method.kind != "tactic" or method.operation not in ("apply", "exact"):
            raise InvalidTreeAction("不是本关可用的证明方法。")
        if method.maxArguments == 1 and len(step.arguments) != 1:
            raise InvalidTreeAction("本关的方法只需要一个证明项。")
        if len(step.arguments) not in (1, 2):
            raise InvalidTreeAction("方法需要一个或两个已填空位。")
        terms = [methods.get(arg) for arg in step.arguments]
        if any(term is None or term.kind != "term" or term.expression is None for term in terms):
            raise InvalidTreeAction("空位只能填入本关配置的项。")
        commands.append(method.operation + " " + " ".join(term.expression for term in terms))
    context = next(c for c in level.contexts if c.id == exercise.contextId)
    binders = " ".join(f"({b.name} : {b.type})" for b in context.bindings)
    header = f"set_option autoImplicit false\nexample {binders} : {exercise.rootGoal.expression} := by\n"
    nodes, accepted, script = [], [], []
    with LeanSession(lean) as session:
        response = session.request({"cmd": header + "  sorry"})
        initial_messages = diagnostics(response)
        if any(m["severity"] == "error" for m in initial_messages):
            raise LeanBackendError("LEAN_CONFIGURATION_ERROR", "题目无法被 Lean 精化：" + str(initial_messages))
        holes = response.get("sorries", [])
        if len(holes) != 1 or type(holes[0].get("proofState")) is not int:
            raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean 未返回初始证明状态。")
        state = holes[0]["proofState"]
        root = {"id": exercise.rootGoal.id, "parentId": None, "open": True,
                "method": None, "arguments": [], **goal_data(holes[0].get("goal"))}
        nodes.append(root)
        pending = [root]
        messages, ok = [], True
        for step, command in zip(steps, commands):
            index = next((i for i, node in enumerate(pending) if node["id"] == step.targetId), None)
            if index is None:
                raise InvalidTreeAction("目标已关闭或不属于当前证明状态。")
            rotated = pending[index:] + pending[:index]
            if index:
                rotation = f"rotate_left {index}"
                response = session.request({"tactic": rotation, "proofState": state})
                if "message" in response or type(response.get("proofState")) is not int:
                    raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean 无法选择目标。")
                state = response["proofState"]
                script.append(rotation)
            response = session.request({"tactic": command, "proofState": state})
            messages = diagnostics(response)
            if any(m["severity"] == "error" for m in messages):
                ok = False
                break
            if type(response.get("proofState")) is not int or not isinstance(response.get("goals"), list):
                raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean 未返回后续证明状态。")
            state = response["proofState"]
            goals = response["goals"]
            old = rotated[1:]
            count = len(goals) - len(old)
            if count < 0:
                raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean 目标数量与操作不匹配。")
            target = rotated[0]
            target.update(open=False, method=methods[step.methodId].label,
                          arguments=[methods[arg].label for arg in step.arguments])
            children = []
            for text in goals[:count]:
                node = {"id": f"goal_{len(nodes)}", "parentId": target["id"], "open": True,
                        "method": None, "arguments": [], **goal_data(text)}
                nodes.append(node)
                children.append(node)
            for node, text in zip(old, goals[count:]):
                node.update(goal_data(text))
            pending = children + old
            script.append(command)
            accepted.append(step.model_dump(include={"targetId", "methodId", "arguments"}))
    complete = ok and not pending
    source = header + "\n".join("  " + line for line in script)
    if complete:
        # Recheck the full proof without sorry for final kernel validation.
        checked = lean.run_command(source)
        final_messages = diagnostics(checked)
        if checked.get("sorries") or any(m["severity"] == "error" for m in final_messages):
            raise LeanBackendError("LEAN_PROOF_ERROR", "完整证明未通过 Lean 最终检查。")
        messages = final_messages
    return {"ok": ok, "complete": complete, "nodes": nodes, "steps": accepted,
            "diagnostics": messages, "source": source}
