import { ApiError } from "./api.js";
import type { CheckResult, GameModule } from "./models.js";

export function resultText(module: GameModule, result: CheckResult): string {
  if (!result.ok) {
    const errors = result.diagnostics.filter(message => message.severity === "error");
    const descriptions = errors.map(message => {
      // Keep the complete original response in the API; exclude the deferred
      // universe topic from teaching text, including Lean error diagnostics.
      return /\bType\b/.test(message.data)
        ? `Lean 返回类型检查错误（第 ${message.pos.line} 行）。`
        : message.data;
    });
    return ["Lean 检查未通过。", ...descriptions].join("\n");
  }
  if ((module.category === "term" || module.category === "proposition") &&
      result.inferredType && !/\bType\b/.test(result.inferredType)) {
    return `Lean 检查通过：${result.target} : ${result.inferredType}`;
  }
  return "Lean 检查通过。";
}

export function errorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : "UNKNOWN_ERROR";
  const messages: Record<string, string> = {
    PROOF_ENGINE_NOT_CONFIGURED: "证明检查暂未开放，本次没有执行检查。",
    LEAN_UNAVAILABLE: "Lean 后端暂不可用，请稍后重试。",
    LEAN_TIMEOUT: "Lean 检查超时，请重试。",
    REQUEST_TIMEOUT: "等待检查结果超时，请重试。",
    NETWORK_ERROR: "无法连接后端，请确认服务已启动后重试。",
    UNKNOWN_MODULE: "未找到这个教学模块，请刷新页面后重试。",
    LEAN_PROCESS_ERROR: "Lean 后端运行异常，本次未获得检查结果。",
    LEAN_PROTOCOL_ERROR: "Lean 返回的信息无法读取，本次未获得检查结果。",
    LEAN_PARSE_ERROR: "Lean 返回的信息无法解析，本次未获得检查结果。",
    LEAN_VERSION_MISMATCH: "Lean 后端版本不匹配，本次未获得检查结果。",
    INVALID_RESPONSE: "后端返回的信息不完整，本次未获得检查结果。",
  };
  return messages[code] ?? "暂时无法完成请求，请稍后重试。";
}
