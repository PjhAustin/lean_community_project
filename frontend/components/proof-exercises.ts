import type { Atlas, Level, Colors } from "../models.js";
import { installMethod, checkProofCode } from "../api.js";
import { errorText } from "../presentation.js";
import { element } from "./dom.js";
import { liveTreeView } from "./live-tree.js";
import { categoryColor } from "../color-resolver.js";

function feedback(): HTMLParagraphElement {
  const p = element("p", "exercise-feedback", "证明检查暂未开放。");
  p.setAttribute("role", "status");
  p.setAttribute("aria-live", "polite");
  return p;
}

export function treeExerciseView(
  level: Level,
  colors: Colors,
  onNavigate?: (id: string) => void,
  options?: { atlas?: Atlas; signal?: AbortSignal; onRegisterReset?: (fn: () => void) => void },
): HTMLElement {
  if (level.tree?.engine === "lean") {
    return liveTreeView(level, colors, {
      atlas: options?.atlas,
      onNavigate,
      signal: options?.signal,
      onRegisterReset: options?.onRegisterReset,
    });
  }
  const root = element("section", "tree-exercise");
  const exercise = level.tree;
  if (!exercise) {
    root.append(element("p", "", "树形安装关卡：题目与可用方法尚未配置。"));
    return root;
  }
  root.append(element("p", "", exercise.prompt));
  const methods = element("div", "method-palette");
  methods.setAttribute("aria-label", "可用方法");
  methods.append(element("h2", "", "可用方法"));
  let draggedId: string | null = null;
  let busy = false;
  for (const method of exercise.methods) {
    const block = element("div", "method-block", method.label);
    block.style.backgroundColor = categoryColor("operation", colors);
    block.draggable = true;
    block.dataset.methodId = method.id;
    block.addEventListener("dragstart", event => {
      if (busy) { event.preventDefault(); return; }
      draggedId = method.id;
      event.dataTransfer?.setData("application/x-lean-method", method.id);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
    });
    block.addEventListener("dragend", () => { draggedId = null; });
    methods.append(block);
  }
  const board = element("div", "proof-board");
  board.setAttribute("aria-label", "从左到右的证明树");
  const target = element("div", "proof-goal");
  target.style.backgroundColor = categoryColor("placeholder", colors);
  target.dataset.targetId = exercise.rootGoal.id;
  target.append(element("code", "", exercise.rootGoal.expression), element("p", "", "将方法拖到此目标上"));
  const message = feedback();
  target.addEventListener("dragover", event => {
    if (!busy && draggedId && exercise.methods.some(method => method.id === draggedId)) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    }
  });
  target.addEventListener("drop", async event => {
    event.preventDefault();
    const id = event.dataTransfer?.getData("application/x-lean-method");
    if (busy || !id || id !== draggedId || !exercise.methods.some(method => method.id === id)) return;
    busy = true;
    target.setAttribute("aria-busy", "true");
    message.textContent = "正在提交方法…";
    try {
      await installMethod(level.id, exercise.rootGoal.id, id);
    } catch (error) {
      // No locally invented subgoals or successful proof state.
      message.textContent = errorText(error);
    } finally {
      busy = false;
      draggedId = null;
      target.setAttribute("aria-busy", "false");
    }
  });
  board.append(target, element("p", "proof-direction", "→ 子目标向右展开"));
  root.append(methods, board, message);
  return root;
}

export function codeExerciseView(level: Level): HTMLElement {
  const root = element("section", "code-exercise");
  const exercise = level.code;
  if (!exercise) {
    root.append(element("p", "", "代码编写关卡：题目与允许的证明方法尚未配置。"));
    return root;
  }
  root.append(element("p", "", exercise.prompt));
  const methods = element("p", "", `可用方法：${exercise.allowedMethods.map(method => method.label).join("、") || "尚未配置"}`);
  const label = element("label", "proof-code-label", "受控证明代码");
  label.htmlFor = "proof-code";
  const editor = element("textarea", "proof-code");
  editor.id = "proof-code";
  editor.value = exercise.starterCode;
  editor.maxLength = 10000;
  editor.spellcheck = false;
  const submit = element("button", "check-button", "提交检查");
  submit.type = "button";
  const message = feedback();
  submit.addEventListener("click", async () => {
    submit.disabled = true;
    editor.readOnly = true;
    message.textContent = "正在提交证明代码…";
    try { await checkProofCode(level.id, editor.value); }
    catch (error) { message.textContent = errorText(error); }
    finally { submit.disabled = false; editor.readOnly = false; }
  });
  root.append(methods, label, editor, submit, message);
  return root;
}
