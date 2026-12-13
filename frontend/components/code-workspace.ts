import type { Level, Colors, CodeInfo } from "../models.js";
import { ApiError, getReferenceTree, submitControlledCode } from "../api.js";
import { getProof } from "../proof-memory.js";
import { errorText } from "../presentation.js";
import { element } from "./dom.js";
import { liveTreeView } from "./live-tree.js";
import { splitWorkspace } from "./split-workspace.js";

export function codeWorkspace(level: Level, colors: Colors, onNavigate?: (id: string) => void): HTMLElement {
  const root = element("section", "code-workspace");
  const exercise = level.code!;
  const proof = exercise.referenceLevelId ? getProof(exercise.referenceLevelId) : undefined;
  if (!proof) {
    root.append(element("p", "", "请先在本次游玩中完成第二关，构建并验证证明树。刷新后需要重新完成。"));
    const back = element("button", "check-button", "前往第二关");
    back.addEventListener("click", () => { if (exercise.referenceLevelId) onNavigate?.(exercise.referenceLevelId); });
    root.append(back);
    return root;
  }
  const treePane = element("section", "reference-tree-pane");
  treePane.setAttribute("aria-label", "第二关证明树，只读");
  const codePane = element("section", "code-input-pane");
  codePane.setAttribute("aria-label", "证明代码输入区");
  const infoPane = element("section", "lean-info-pane");
  infoPane.setAttribute("aria-label", "Lean Info");
  treePane.append(element("h2", "pane-title", "第二关证明树 · 只读"));
  codePane.append(element("h2", "pane-title", "证明代码"));
  infoPane.append(element("h2", "pane-title", "Lean Info"));
  const treeBody = element("div", "pane-body", "正在验证引用树…");
  const codeBody = element("div", "pane-body");
  const infoBody = element("div", "pane-body");
  treePane.append(treeBody); codePane.append(codeBody); infoPane.append(infoBody);
  const stamp = element("p", "info-stamp", "正在读取 Lean 初始状态…");
  const info = element("div", "lean-info-content");
  info.setAttribute("aria-live", "polite");
  infoBody.append(stamp, info);
  const declaration = element("pre", "code-declaration");
  const label = element("label", "proof-code-label", "受控证明代码（仅填写 by 后的内容）");
  label.htmlFor = "proof-code";
  const editor = element("textarea", "proof-code");
  editor.id = "proof-code"; editor.value = exercise.starterCode; editor.maxLength = 10000; editor.spellcheck = false;
  const submit = element("button", "check-button", "提交检查");
  submit.type = "button"; submit.disabled = true;
  const feedback = element("p", "code-feedback", "代码区初始为空。可点击方法册查看代码写法。");
  feedback.setAttribute("role", "status");
  codeBody.append(declaration, label, editor, submit, feedback);
  root.append(element("p", "workspace-prompt", exercise.prompt), splitWorkspace([treePane, codePane, infoPane]));
  const showInfo = (state: CodeInfo) => {
    info.replaceChildren();
    info.append(element("p", "", state.complete ? "所有目标已解决，Lean 最终检查通过。" : `${state.goals.length} 个待证明目标`));
    for (const goal of state.goals) info.append(element("pre", "info-goal", `${goal.context}\n⊢ ${goal.expression}`));
    if (state.errorLine !== null) info.append(element("p", "", `第 ${state.errorLine} 行`));
    for (const message of state.diagnostics) info.append(element("pre", "info-diagnostic", `${message.severity}\n${message.data}`));
  };
  editor.addEventListener("input", () => { stamp.textContent = "代码已修改，尚未检查；下方为上次验证状态。"; });
  submit.addEventListener("click", async () => {
    submit.disabled = true; editor.readOnly = true;
    feedback.textContent = "Lean 正在检查…";
    stamp.textContent = "正在验证当前提交…";
    try {
      const state = await submitControlledCode(level.id, editor.value, proof);
      showInfo(state);
      stamp.textContent = "当前提交的 Lean 返回信息";
      feedback.textContent = state.complete ? "Lean 证明检查通过。" : state.ok ? "Lean 已执行，仍有待证明目标。" : "Lean 检查未通过。";
    } catch (error) {
      const detail = error instanceof ApiError && ["INVALID_PROOF_CODE", "REFERENCE_TREE_REQUIRED"].includes(error.code) ? error.detail : errorText(error);
      feedback.textContent = detail;
      stamp.textContent = "本次未获得新的 Lean 结果；下方保留上次验证状态。";
    } finally { submit.disabled = false; editor.readOnly = false; }
  });
  void (async () => {
    try {
      const reference = await getReferenceTree(level.id, proof);
      treeBody.replaceChildren(liveTreeView(reference.level, colors, {referenceState: reference.state}));
      declaration.textContent = reference.initial.source.split("\n").find(line => line.startsWith("example ")) ?? "";
      showInfo({ok: true, complete: false, goals: reference.initial.nodes.filter(node => node.open), diagnostics: [], errorLine: null});
      stamp.textContent = "Lean 初始证明状态";
      submit.disabled = false;
    } catch (error) {
      treeBody.textContent = errorText(error);
      stamp.textContent = "引用树验证失败，暂不能提交代码。";
    }
  })();
  return root;
}
