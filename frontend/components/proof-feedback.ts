import type { ProofMethod, ProofStep, TreeExplanation, TreeState } from "../models.js";
import type { Draft } from "./proof-history.js";

export function formatStep(step: ProofStep, methods: Map<string, ProofMethod>): string {
  const method = methods.get(step.methodId);
  const args = step.arguments.map(id => methods.get(id)?.expression ?? id);
  return [method?.operation ?? step.methodId, ...args].join(" ");
}

export interface PedagogicalExplanation {
  title: string;
  body: string;
  tone: "info" | "success" | "error";
}

export function explainProofState(
  state: TreeState,
  drafts: Map<string, Draft>,
  methods: Map<string, ProofMethod>,
  errorMessage: string | null,
  rules: TreeExplanation[] = [],
): PedagogicalExplanation {
  if (errorMessage) {
    return { title: "这一步在 Lean 中不成立", body: summarizeLeanError(errorMessage), tone: "error" };
  }
  if (state.complete) {
    const steps = state.steps.map(step => formatStep(step, methods));
    return {
      title: "证明完成",
      body: steps.length ? `Lean 已验证你的证明步骤：${steps.join(" → ")}。` : "所有目标已解决。",
      tone: "success",
    };
  }
  const goal = state.nodes.find(n => n.open);
  const last = state.steps.at(-1);
  const draft = goal && drafts.get(goal.id);
  if (draft) {
    const name = methods.get(draft.methodId)?.label ?? draft.methodId;
    return {
      title: `已放置方法 ${name}`,
      body: draft.slots.includes(null) ? "把证明项拖入空位，填满后会自动验证。" : "请查看 Lean 的验证结果。",
      tone: "info",
    };
  }
  if (last && goal) {
    const match = rules.find(rule => rule.goal === goal.expression && rule.methodId === last.methodId
      && rule.arguments.length === last.arguments.length
      && rule.arguments.every((arg, i) => arg === last.arguments[i]));
    return {
      title: `当前目标：⊢ ${goal.expression}`,
      body: match?.text ?? `已执行 ${formatStep(last, methods)}。请继续证明 ${goal.expression}。`,
      tone: "info",
    };
  }
  return {
    title: goal ? `当前目标：⊢ ${goal.expression}` : "证明目标",
    body: "把方法拖到目标右侧的接口，再填入证明项。也可以先选中模块，再点击放置位置。",
    tone: "info",
  };
}

export function summarizeLeanError(raw: string): string {
  if (/Type mismatch/i.test(raw)) {
    const types = raw.match(/has type\s+([^\n]+)\s+but is expected to have type\s+([^\n]+)/i);
    return types ? `类型不匹配。当前项的类型是 ${types[1]?.trim()}，这里需要 ${types[2]?.trim()}。`
      : "类型不匹配。请检查证明项的类型和参数顺序。";
  }
  if (/Function expected/i.test(raw)) return "第一个参数需要是函数，请检查参数顺序。";
  if (/failed to unify|could not unify/i.test(raw)) return "无法统一目标类型，请检查方法的结论是否与目标匹配。";
  return "当前组合未通过 Lean 检查。请检查参数或展开原始诊断。";
}
