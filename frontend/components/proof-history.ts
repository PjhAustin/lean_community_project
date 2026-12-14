import type { ProofMethod, ProofStep, TreeState } from "../models.js";

export interface Draft {
  methodId: string;
  slots: (string | null)[];
}

export interface ProofSnapshot {
  state: TreeState;
  drafts: [string, Draft][];
}

export class ProofHistory {
  private entries: ProofSnapshot[] = [];
  private cursor = -1;

  reset(initialState: TreeState): void {
    this.entries = [{ state: structuredClone(initialState), drafts: [] }];
    this.cursor = 0;
  }

  push(state: TreeState, drafts: Map<string, Draft>): void {
    const snapshot: ProofSnapshot = {
      state: structuredClone(state),
      drafts: [...drafts.entries()].map(([k, v]) => [k, { methodId: v.methodId, slots: [...v.slots] }]),
    };
    this.entries = this.entries.slice(0, this.cursor + 1);
    this.entries.push(snapshot);
    this.cursor = this.entries.length - 1;
  }

  current(): ProofSnapshot {
    if (this.cursor < 0 || !this.entries[this.cursor]) {
      throw new Error("ProofHistory is empty");
    }
    return this.entries[this.cursor]!;
  }

  canUndo(): boolean {
    return this.cursor > 0;
  }

  canRedo(): boolean {
    return this.cursor >= 0 && this.cursor < this.entries.length - 1;
  }

  undo(): ProofSnapshot | null {
    if (!this.canUndo()) return null;
    this.cursor--;
    return this.cloneSnapshot(this.entries[this.cursor]!);
  }

  redo(): ProofSnapshot | null {
    if (!this.canRedo()) return null;
    this.cursor++;
    return this.cloneSnapshot(this.entries[this.cursor]!);
  }

  private cloneSnapshot(snapshot: ProofSnapshot): ProofSnapshot {
    return {
      state: structuredClone(snapshot.state),
      drafts: snapshot.drafts.map(([k, v]) => [k, { methodId: v.methodId, slots: [...v.slots] }]),
    };
  }
}

export function affectedDownstreamSteps(steps: ProofStep[], targetId: string): number {
  const index = steps.findIndex(step => step.targetId === targetId);
  if (index < 0) return 0;
  return steps.length - index - 1;
}

export type CodeLineStatus = "header" | "verified" | "draft" | "checking" | "error";

export interface CodePreviewLine {
  lineNumber: number;
  text: string;
  targetId: string | null;
  status: CodeLineStatus;
}

export function buildCodePreview(
  state: TreeState,
  drafts: Map<string, Draft>,
  methods: Map<string, ProofMethod>,
  checkingTargetId: string | null,
  errorTargetId: string | null,
): CodePreviewLine[] {
  const lines: CodePreviewLine[] = [];
  const headerLine = state.source.split("\n").find(line => line.startsWith("example ")) ?? "example : _ := by";
  lines.push({ lineNumber: 1, text: headerLine, targetId: null, status: "header" });

  let lineNo = 2;
  const seenTargets = new Set<string>();
  for (const step of state.steps) {
    const method = methods.get(step.methodId);
    const op = method?.operation ?? method?.label ?? step.methodId;
    const args = step.arguments.map(arg => methods.get(arg)?.expression ?? methods.get(arg)?.label ?? arg);
    lines.push({
      lineNumber: lineNo++,
      text: `  ${op} ${args.join(" ")}`,
      targetId: step.targetId,
      status: "verified",
    });
    seenTargets.add(step.targetId);
  }

  for (const [targetId, draft] of drafts.entries()) {
    if (seenTargets.has(targetId)) continue;
    const method = methods.get(draft.methodId);
    const op = method?.operation ?? method?.label ?? draft.methodId;
    const args = draft.slots.map(slot => (slot ? (methods.get(slot)?.expression ?? methods.get(slot)?.label ?? slot) : "_"));
    const status: CodeLineStatus =
      checkingTargetId === targetId ? "checking"
        : errorTargetId === targetId ? "error"
        : "draft";
    lines.push({
      lineNumber: lineNo++,
      text: `  ${op} ${args.join(" ")}`,
      targetId,
      status,
    });
  }

  if (lines.length === 1) {
    lines.push({
      lineNumber: 2,
      text: "  -- 拖入方法后将在此生成对应 Lean 代码",
      targetId: null,
      status: "draft",
    });
  }

  return lines;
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
): PedagogicalExplanation {
  if (errorMessage) {
    const friendly = summarizeLeanError(errorMessage);
    return { title: "这一步在 Lean 中不成立", body: friendly, tone: "error" };
  }

  if (state.complete) {
    const first = state.steps[0];
    if (state.steps.length === 2 && first?.methodId === "apply" && first.arguments[0] === "h") {
      return {
        title: "证明完成（反向归约路径）",
        body: "你先用 apply h 把目标 Q 归约为 P，再用 exact hp 提供了 P 的证明，Lean 已完成不含 sorry 的最终验证。",
        tone: "success",
      };
    }
    if (state.steps.length === 1 && first && first.arguments.length === 2) {
      const op = methods.get(first.methodId)?.label ?? first.methodId;
      return {
        title: "证明完成（一步构造路径）",
        body: `你用 ${op} ${first.arguments.join(" ")} 直接将 h : P → Q 作用在 hp : P 上，一步构造出 Q 的证明，Lean 最终验证通过。`,
        tone: "success",
      };
    }
    return {
      title: "证明完成",
      body: "所有目标已解决，且完整证明已通过 Lean 的最终内核检查。",
      tone: "success",
    };
  }

  const openGoals = state.nodes.filter(node => node.open);
  if (state.steps.length > 0 && openGoals.length > 0) {
    const lastStep = state.steps[state.steps.length - 1]!;
    const newGoal = openGoals[0]!;
    if (lastStep.methodId === "apply" && lastStep.arguments[0] === "h" && newGoal.expression === "P") {
      return {
        title: "已生成新目标：⊢ P",
        body: "h 能把 P 的证明变成 Q 的证明，所以现在只需证明 P。接下来把 exact 放到 P 右侧的「拖入方法」接口，再把 hp 放入参数槽即可。",
        tone: "info",
      };
    }
    return {
      title: `新目标：⊢ ${newGoal.expression}`,
      body: `已应用 ${lastStep.methodId} ${lastStep.arguments.join(" ")}，Lean 返回了新的待证明目标 ${newGoal.expression}，请继续在其右侧安装方法。`,
      tone: "info",
    };
  }

  if (drafts.size > 0) {
    const [, draft] = [...drafts.entries()][0]!;
    const methodLabel = methods.get(draft.methodId)?.label ?? draft.methodId;
    if (draft.slots.some(slot => slot === null)) {
      return {
        title: `已放置方法 ${methodLabel}`,
        body: `接下来把左侧的证明项（h 或 hp）拖入 ${methodLabel} 的参数槽中；填满后会自动交给 Lean 验证。`,
        tone: "info",
      };
    }
  }

  const rootExpr = state.nodes[0]?.expression ?? "Q";
  return {
    title: `当前目标：⊢ ${rootExpr}`,
    body: "从左侧「方法册」拖动 apply 或 exact 到目标右侧的「拖入方法」接口，再把 h 或 hp 放入参数槽（也可点击选中后再点目标位置）。",
    tone: "info",
  };
}

export function summarizeLeanError(raw: string): string {
  if (/Type mismatch/i.test(raw)) {
    if (/has type[\s\S]*P → Q[\s\S]*expected[\s\S]*Q/i.test(raw)) {
      return "类型不匹配：h 的类型是 P → Q（函数），而当前需要的是 Q。你可以用 apply h，或者给 exact 切换为 2 个参数槽并填入 h 和 hp。";
    }
    if (/has type[\s\S]*P[\s\S]*expected[\s\S]*Q/i.test(raw)) {
      return "类型不匹配：hp 只能证明 P，无法直接证明 Q。先用 h : P → Q 把目标变成 P，或将 h 作用在 hp 上。";
    }
    return "类型不匹配：填入的证明项类型与当前目标或函数参数要求不一致。请检查参数顺序或展开下方 Lean 原始诊断。";
  }
  if (/Function expected/i.test(raw)) {
    return "参数顺序有误：第一个参数必须是函数（如 h : P → Q），而当前填入的项不是函数。";
  }
  if (/failed to unify/i.test(raw) || /could not unify/i.test(raw)) {
    return "无法统一目标类型：该方法和参数无法匹配当前待证明目标，请尝试更换方法或参数。";
  }
  return "当前组合未通过 Lean 类型检查。你可以直接替换参数槽中的项，或展开下方 Lean 原始诊断查看详情。";
}
