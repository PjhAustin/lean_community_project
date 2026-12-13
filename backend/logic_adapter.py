"""Translate configured module IDs to #check; Lean alone checks correctness."""

from pydantic import ValidationError

from backend.lean_interface import LeanBackendError, LeanInterface
from backend.models import CheckRequest, CheckResult, Diagnostic, Level


class UnknownModuleError(LookupError):
    pass


class LogicAdapter:
    def __init__(self, levels: dict[str, Level], lean: LeanInterface):
        self.levels = levels
        self.lean = lean

    def check(self, request: CheckRequest) -> CheckResult:
        level = self.levels.get(request.levelId)
        module = next((m for m in level.modules if m.id == request.moduleId), None) if level else None
        if level is None or module is None:
            raise UnknownModuleError("未找到指定关卡或模块。")
        if module.category == "operation":
            raise UnknownModuleError("操作模块尚未实现。")
        context = next(c for c in level.contexts if c.id == module.contextId)
        lines = ["set_option autoImplicit false", "section"]
        lines.extend(f"variable ({binding.name} : {binding.type})" for binding in context.bindings)
        check_line = len(lines) + 1
        lines.extend([f"#check {module.checkTarget}", "end"])
        response = self.lean.run_command("\n".join(lines))
        raw_messages = response.get("messages", [])
        if not isinstance(raw_messages, list):
            raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean 的 messages 字段必须是数组。")
        try:
            diagnostics = [Diagnostic.model_validate(message) for message in raw_messages]
        except ValidationError as exc:
            raise LeanBackendError("LEAN_PROTOCOL_ERROR", "Lean 诊断信息结构无法解析。") from exc
        if response.get("sorries"):
            raise LeanBackendError("LEAN_PROTOCOL_ERROR", "基础检查意外包含未完成的证明。")
        inferred_type = None
        ok = not any(message.severity == "error" for message in diagnostics)
        if ok:
            checks = [m for m in diagnostics if m.severity == "info" and m.pos.line == check_line]
            prefix = module.checkTarget + " : "
            if len(checks) != 1 or not checks[0].data.startswith(prefix):
                raise LeanBackendError("LEAN_PARSE_ERROR", "无法可靠提取 #check 返回的类型。")
            inferred_type = checks[0].data[len(prefix):].strip()
            if not inferred_type:
                raise LeanBackendError("LEAN_PARSE_ERROR", "#check 返回了空类型。")
        # This is decoding a fixed diagnostic format, not comparing Lean types.
        # In particular, module.type is never used to determine success.
        return CheckResult(
            levelId=level.id, moduleId=module.id, contextId=context.id,
            target=module.checkTarget, ok=ok, inferredType=inferred_type,
            diagnostics=diagnostics,
        )

