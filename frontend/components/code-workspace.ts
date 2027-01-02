import { icon } from "./graphics.js";
import type { Level, Colors, CodeInfo } from "../models.js";
import { ApiError, getReferenceTree, submitControlledCode } from "../api.js";
import { getProof } from "../proof-memory.js";
import { errorText } from "../presentation.js";
import { element } from "./dom.js";
import { liveTreeView } from "./live-tree.js";
import { codeGuide } from "./code-guide.js";
import { splitWorkspace } from "./split-workspace.js";

function renderHighlightedCode(container: HTMLElement, source: string, errorLine: number | null, terms: Set<string>): void {
  const lines = source.length ? source.split("\n") : [""];
  container.replaceChildren();
  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const row = element("div", "code-hl-line");
    if (errorLine === lineNo) row.classList.add("is-error-line");
    const tokens = raw.split(/(\s+)/);
    if (!raw.length) {
      row.append(document.createTextNode("\u00A0"));
    } else {
      for (const tok of tokens) {
        if (!tok) continue;
        if (/^(intro|apply|exact|have)$/.test(tok)) {
          row.append(element("span", "tok-keyword", tok));
        } else if (terms.has(tok)) {
          row.append(element("span", "tok-term", tok));
        } else {
          row.append(document.createTextNode(tok));
        }
      }
    }
    container.append(row);
  });
}

function renderGutter(gutter: HTMLElement, source: string, errorLine: number | null): void {
  const count = Math.max(1, source.split("\n").length);
  gutter.replaceChildren();
  for (let i = 1; i <= count; i++) {
    const num = element("div", "code-gutter-line", String(i));
    if (errorLine === i) num.classList.add("is-error-line");
    gutter.append(num);
  }
}

export function codeWorkspace(level: Level, colors: Colors, onNavigate?: (id: string) => void, signal?: AbortSignal, onComplete?: () => void): HTMLElement {
  const root = element("section", "code-workspace");
  const exercise = level.code!;
  const playerProof = exercise.referenceLevelId ? getProof(exercise.referenceLevelId) : undefined;
  const proof = playerProof ?? exercise.testReferenceSteps ?? [];
  if (!exercise.goal && !proof.length) {
    const empty = element("div", "empty-state-card");
    empty.append(
      element("h2", "", "尚未完成前置关卡"),
      element("p", "", "请先在本次游玩中完成前置关卡，构建并验证证明树。刷新后需要重新完成。"),
    );
    const back = element("button", "check-button", "前往前置关卡");
    back.type = "button";
    back.addEventListener("click", () => { if (exercise.referenceLevelId) onNavigate?.(exercise.referenceLevelId); });
    empty.append(back);
    root.append(empty);
    return root;
  }

  const treePane = element("section", "reference-tree-pane");
  const treeTitle = exercise.goal ? "证明目标" : playerProof ? "前置关卡证明树" : "示例证明树";
  treePane.setAttribute("aria-label", exercise.goal ? treeTitle : treeTitle + "，只读");
  const codePane = element("section", "code-input-pane");
  codePane.setAttribute("aria-label", "证明代码输入区");
  const infoPane = element("section", "lean-info-pane");
  infoPane.setAttribute("aria-label", "Lean Info");

  treePane.append(element("h2", "pane-title", exercise.goal ? treeTitle : treeTitle + " · 只读"));
  codePane.append(element("h2", "pane-title", "证明代码"));
  infoPane.append(element("h2", "pane-title", "Lean Info"));

  treePane.firstElementChild!.prepend(icon("tree"));
  codePane.firstElementChild!.prepend(icon("edit"));
  infoPane.firstElementChild!.prepend(icon("info"));

  const treeBody = element("div", "pane-body", "正在验证引用树…");
  const codeBody = element("div", "pane-body");
  const infoBody = element("div", "pane-body");
  treePane.append(treeBody);
  codePane.append(codeBody);
  infoPane.append(infoBody);

  const stamp = element("p", "info-stamp", "正在读取 Lean 初始状态…");
  const info = element("div", "lean-info-content");
  info.setAttribute("aria-live", "polite");
  infoBody.append(stamp, info);

  const declaration = element("pre", "code-declaration");
  const label = element("label", "proof-code-label", "受控证明代码（仅填写 by 后的内容）");
  label.htmlFor = "proof-code";

  // Code editor shell with line numbers + syntax highlight backdrop
  const editorShell = element("div", "code-editor-shell");
  const gutter = element("div", "code-editor-gutter");
  gutter.setAttribute("aria-hidden", "true");
  const editorStage = element("div", "code-editor-stage");
  const highlightLayer = element("div", "code-editor-highlight");
  highlightLayer.setAttribute("aria-hidden", "true");
  const editor = element("textarea", "proof-code");
  editor.id = "proof-code";
  editor.value = "";
  editor.readOnly = true;
  editor.wrap = "off";
  editor.maxLength = 10000;
  editor.spellcheck = false;
  editor.placeholder = "请填写 by 后的证明步骤，每行一步";
  const terms = new Set(exercise.allowedMethods.filter(m => m.kind === "term").map(m => m.expression ?? m.id));
  editorStage.append(highlightLayer, editor);
  editorShell.append(gutter, editorStage);

  let currentErrorLine: number | null = null;
  const syncEditorOverlay = () => {
    renderGutter(gutter, editor.value, currentErrorLine);
    renderHighlightedCode(highlightLayer, editor.value, currentErrorLine, terms);
    syncScroll();
  };

  // Width changes can clamp the textarea offset independently of its highlight layer.
  const syncScroll = () => {
    highlightLayer.scrollLeft = editor.scrollLeft;
    highlightLayer.scrollTop = gutter.scrollTop = editor.scrollTop;
  };
  syncEditorOverlay();
  const editorResize = new ResizeObserver(syncScroll);
  editorResize.observe(editor);
  signal?.addEventListener("abort", () => editorResize.disconnect(), {once: true});
  editor.addEventListener("scroll", syncScroll);

  const actionRow = element("div", "code-actions-row");
  const submit = element("button", "check-button", "提交检查");
  submit.type = "button";
  submit.disabled = true;
  const shortcutHint = element("span", "shortcut-hint", "⌘/Ctrl + Enter 提交");
  actionRow.append(submit, shortcutHint);

  const feedback = element("p", "code-feedback", "代码区初始为空。可点击左侧方法册查看代码写法。");
  feedback.setAttribute("role", "status");
  codeBody.append(declaration, label, editorShell, actionRow, feedback);

  const next = element("button", "check-button", "下一题");
  next.type = "button";
  next.hidden = true;
  next.addEventListener("click", () => {
    if (exercise.practiceLevelId) onNavigate?.(exercise.practiceLevelId);
  });
  actionRow.append(next);
  root.append(element("p", "workspace-prompt", exercise.prompt),
    splitWorkspace([treePane, codePane, infoPane], exercise.goal ? [0.27, 0.43, 0.30] : undefined));

  const showInfo = (state: CodeInfo) => {
    info.replaceChildren();
    const summary = element(
      "p",
      `info-summary ${state.complete ? "is-success" : state.ok ? "is-open" : "is-error"}`,
      state.complete ? "所有目标已解决，Lean 最终检查通过。" : `${state.goals.length} 个待证明目标`,
    );
    info.append(summary);
    for (const goal of state.goals) {
      info.append(element("pre", "info-goal", `${goal.context}\n⊢ ${goal.expression}`));
    }
    if (state.errorLine !== null) {
      info.append(element("p", "info-error-line-badge", `错误位置：第 ${state.errorLine} 行`));
    }
    for (const message of state.diagnostics) {
      info.append(element("pre", "info-diagnostic", `${message.severity}\n${message.data}`));
    }
  };

  editor.addEventListener("input", () => {
    next.hidden = true;
    feedback.textContent = "可以随时提交，查看还需要证明什么。";
    currentErrorLine = null;
    syncEditorOverlay();
    stamp.textContent = "代码已修改，尚未检查；下方为上次验证状态。";
  });

  const runCheck = async () => {
    if (submit.disabled || document.body.classList.contains("has-proof-guide")) return;
    submit.disabled = true;
    editor.readOnly = true;
    next.hidden = true;
    feedback.textContent = "Lean 正在检查…";
    stamp.textContent = "正在验证当前提交…";
    try {
      const state = await submitControlledCode(level.id, editor.value, proof);
      if (signal?.aborted) return;
      if (state.complete) {
        onComplete?.();
        next.hidden = !exercise.practiceLevelId;
      }
      currentErrorLine = state.errorLine;
      syncEditorOverlay();
      showInfo(state);
      stamp.textContent = "当前提交的 Lean 返回信息";
      feedback.textContent = state.complete
        ? "Lean 证明检查通过。" + (exercise.completionNote ?? "")
        : state.ok
          ? "Lean 已执行，仍有待证明目标。"
          : "Lean 检查未通过。";
    } catch (error) {
      const detail = error instanceof ApiError && ["INVALID_PROOF_CODE", "REFERENCE_TREE_REQUIRED"].includes(error.code)
        ? error.detail
        : errorText(error);
      const match = /第 (\d+) 行/.exec(detail);
      currentErrorLine = match ? Number(match[1]) : null;
      syncEditorOverlay();
      feedback.textContent = detail;
      const errorMessage = element("pre", "info-diagnostic", detail);
      info.querySelector(".submission-error")?.remove();
      errorMessage.classList.add("submission-error");
      info.prepend(errorMessage);
      stamp.textContent = "本次未获得新的 Lean 结果；下方保留上次验证状态。";
    } finally {
      submit.disabled = false;
      editor.readOnly = false;
    }
  };

  submit.addEventListener("click", () => void runCheck());
  editor.addEventListener("keydown", event => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void runCheck();
    }
  });

  void (async () => {
    try {
      if (exercise.goal) {
        const bindings = level.contexts!.find(c => c.id === exercise.contextId)!.bindings;
        const context = bindings.map(b => `${b.name} : ${b.type}`);
        declaration.textContent = `example ${context.map(c => `(${c})`).join(" ")} : ${exercise.goal} := by`;
        treeBody.replaceChildren(element("code", "practice-goal", exercise.goal));
        for (const [i, hint] of (exercise.hints ?? []).entries()) {
          const item = element("details", "practice-hint");
          item.append(element("summary", "", `提示 ${i + 1}`), element("p", "", hint));
          treeBody.append(item);
        }
        showInfo({ok: true, complete: false, goals: [{context: context.join("\n"), expression: exercise.goal}],
          diagnostics: [], errorLine: null});
        stamp.textContent = "题目初始状态";
        editor.readOnly = false;
        submit.disabled = false;
        return;
      }
      const reference = await getReferenceTree(level.id, proof);
      if (signal?.aborted || !root.isConnected) return;
      treeBody.replaceChildren(liveTreeView(reference.level, colors, { referenceState: reference.state }));
      declaration.textContent = reference.initial.source.split("\n").find(line => line.startsWith("example ")) ?? "";
      showInfo({
        ok: true,
        complete: false,
        goals: reference.initial.nodes.filter(node => node.open),
        diagnostics: [],
        errorLine: null,
      });
      stamp.textContent = "Lean 初始证明状态";
      editor.readOnly = false;
      submit.disabled = false;
      if (level.code?.showGuide) {
        codeGuide(root, editorShell, reference.state.steps, reference.level.tree!.methods, signal);
      }
    } catch (error) {
      if (signal?.aborted || !root.isConnected) return;
      treeBody.textContent = errorText(error);
      stamp.textContent = "引用树验证失败，暂不能提交代码。";
    }
  })();

  return root;
}
