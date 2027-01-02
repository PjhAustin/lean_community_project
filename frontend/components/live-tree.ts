import { bookSidebar } from "./atlas.js";
import { markdownView } from "./markdown.js";
import { icon } from "./graphics.js";
import type { Atlas, Colors, Level, ProofMethod, ProofStep, TreeState } from "../models.js";
import { applyTreeStep, getTreeState } from "../api.js";
import { errorText } from "../presentation.js";
import { element } from "./dom.js";
import { categoryColor, typeColor } from "../color-resolver.js";
import { arityStepper, methodBook, visibleProofMethods } from "./method-book.js";
import { PointerDragManager, type DragPayload, type DropCandidate } from "./drag-manager.js";
import {
  affectedDownstreamSteps,
  ProofHistory,
  type Draft,
} from "./proof-history.js";
import { outerPremise, proofGuide } from "./proof-guide.js";
import { setupProofCanvas } from "./proof-canvas.js";
import { buildReadOnlyTree } from "./read-only-tree.js";
import { explainProofState, formatStep } from "./proof-feedback.js";
import { forgetProof, rememberProof } from "../proof-memory.js";

export interface LiveTreeOptions {
  signal?: AbortSignal;
  referenceState?: TreeState;
  atlas?: Atlas;
  onNavigate?: (id: string) => void;
  onRegisterReset?: (resetFn: () => void) => void;
}

export function bindProofShortcuts(
  host: Window, signal: AbortSignal | undefined,
  onDown: (event: KeyboardEvent) => void, onUp: (event: KeyboardEvent) => void,
  dispose: () => void,
): void {
  if (signal?.aborted) return dispose();
  host.addEventListener("keydown", onDown, { signal });
  host.addEventListener("keyup", onUp, { signal });
  signal?.addEventListener("abort", dispose, { once: true });
}

interface PendingUpstreamAction {
  targetId: string;
  affectedCount: number;
  description: string;
  apply: () => void;
}

export function liveTreeView(level: Level, colors: Colors, options?: LiveTreeOptions): HTMLElement {
  if (options?.referenceState) {
    return buildReadOnlyTree(level, colors, options.referenceState);
  }

  const exercise = level.tree!;
  const methods = new Map<string, ProofMethod>(exercise.methods.map(m => [m.id, m]));
  const hasIntro = exercise.methods.some(m => m.introduces);
  const history = new ProofHistory();
  let drafts = new Map<string, Draft>();
  let busy = false;
  let requestSeq = 0;
  let checkingTargetId: string | null = null;
  let errorTargetId: string | null = null;
  let lastErrorRaw: string | null = null;
  let serviceError: { message: string; retry: () => void } | null = null;
  let selectedBlock: DragPayload | null = null;
  let selectedCanvasNode: { targetId: string; slotIndex?: number } | null = null;
  let pendingUpstream: PendingUpstreamAction | null = null;
  let linkedHoverTarget: string | null = null;
  let activeDrawer: "info" | null = null;
  let initialState: TreeState | null = null;
  let guide: ReturnType<typeof proofGuide> | undefined;
  // Verified tutorial steps become the immutable baseline for this visit.
  const lockedTargets = new Set<string>();
  const isLocked = (targetId: string) => lockedTargets.has(targetId);

  const current = (): TreeState => history.current().state;

  const shell = element("div", "atlas-shell tree-exercise live-tree");
  const methodBookHost = element("div", "method-book-host");
  const sidebar = bookSidebar(shell, options?.atlas, colors, methodBookHost, true);

  const mainStage = element("div", "lesson tree-main-stage");

  const titleEl = element("h1", "exercise-title", level.title);
  const promptEl = element("p", "tree-prompt", exercise.prompt);
  const contextPre = element("pre", "proof-context");

  const upstreamBar = element("div", "upstream-confirm-bar");
  upstreamBar.hidden = true;
  upstreamBar.setAttribute("role", "alertdialog");
  upstreamBar.setAttribute("aria-label", "修改上游步骤确认");

  const selectionBanner = element("div", "selection-hint-bar");
  selectionBanner.hidden = true;

  // Spacious Proof Canvas
  const canvasViewport = element("div", "proof-canvas");
  canvasViewport.tabIndex = 0;
  canvasViewport.setAttribute("aria-label", "证明树交互画布，可拖动空白处平移或缩放");
  const canvasTransform = element("div", "proof-canvas-transform");
  const board = element("div", "proof-board live-proof-board");
  board.setAttribute("aria-label", "从左到右的证明树");
  canvasTransform.append(board);
  canvasViewport.append(canvasTransform);

  // Clean feedback + unobtrusive controls row
  const feedbackRow = element("div", "tree-feedback-row");
  const feedbackLeft = element("div", "tree-feedback-left");
  const feedbackMessage = element("p", "exercise-feedback", "正在读取 Lean 证明目标…");
  feedbackMessage.setAttribute("role", "status");
  feedbackMessage.setAttribute("aria-live", "polite");
  const retryBtn = element("button", "toolbar-btn toolbar-btn-primary", "重试");
  retryBtn.type = "button";
  retryBtn.hidden = true;
  retryBtn.addEventListener("click", () => { if (serviceError) serviceError.retry(); });
  feedbackLeft.append(feedbackMessage, retryBtn);

  const controlsRight = element("div", "tree-controls-right");
  const undoBtn = element("button", "subtle-btn", "撤销");
  undoBtn.prepend(icon("undo"));
  undoBtn.type = "button";
  undoBtn.title = "撤销 (⌘/Ctrl+Z)";
  undoBtn.disabled = true;
  undoBtn.addEventListener("click", () => performUndo());

  const redoBtn = element("button", "subtle-btn", "重做");
  redoBtn.prepend(icon("redo"));
  redoBtn.type = "button";
  redoBtn.title = "重做 (⌘/Ctrl+Shift+Z)";
  redoBtn.disabled = true;
  redoBtn.addEventListener("click", () => performRedo());

  const zoomOutBtn = element("button", "subtle-btn subtle-btn-icon", "−");
  zoomOutBtn.type = "button";
  zoomOutBtn.setAttribute("aria-label", "缩小画布");
  zoomOutBtn.addEventListener("click", () => zoomBy(-0.12));

  const zoomLabel = element("span", "zoom-readout", "100%");

  const zoomInBtn = element("button", "subtle-btn subtle-btn-icon", "+");
  zoomInBtn.type = "button";
  zoomInBtn.setAttribute("aria-label", "放大画布");
  zoomInBtn.addEventListener("click", () => zoomBy(0.12));

  const fitBtn = element("button", "subtle-btn", "适配画布");
  fitBtn.prepend(icon("fit"));
  fitBtn.type = "button";
  fitBtn.addEventListener("click", () => fitCanvas());

  const drawerBtns = new Map<"info", HTMLButtonElement>();
  const drawerSpecs: { key: "info"; label: string }[] = [
    { key: "info", label: "Lean Info" },
  ];
  for (const spec of drawerSpecs) {
    const btn = element("button", "subtle-btn drawer-toggle-btn", spec.label);
    btn.prepend(icon(spec.key));
    btn.type = "button";
    btn.setAttribute("aria-pressed", "false");
    btn.addEventListener("click", () => {
      activeDrawer = activeDrawer === spec.key ? null : spec.key;
      renderDrawer();
    });
    drawerBtns.set(spec.key, btn);
  }

  controlsRight.append(
    undoBtn, redoBtn,
    element("span", "controls-sep", ""),
    zoomOutBtn, zoomLabel, zoomInBtn, fitBtn,
    element("span", "controls-sep", ""),
    ...drawerBtns.values(),
  );
  feedbackRow.append(feedbackLeft, controlsRight);

  // Pedagogical step note + error diagnostic (only shown when relevant)
  const stepNoteEl = element("div", "step-note-box");
  stepNoteEl.hidden = true;

  // Completion card (only shown when complete)
  const completionCard = element("div", "completion-card");
  completionCard.hidden = true;

  // On-demand Drawer (Lean Info)
  const drawerHost = element("div", "tree-drawer");
  drawerHost.hidden = true;

  mainStage.append(
    titleEl,
    promptEl,
    contextPre,
    upstreamBar,
    selectionBanner,
    canvasViewport,
    feedbackRow,
    stepNoteEl,
    completionCard,
    drawerHost,
  );

  shell.append(sidebar, mainStage);

  const { fitCanvas, scrollGoalIntoViewIfNeeded, zoomBy } = setupProofCanvas(
    canvasViewport, canvasTransform, board, zoomLabel, () => dragManager.isDragging(), options?.signal,
  );

  const pendingGoal = () => current().nodes.find(node => node.open);
  const acceptsGuidedDrop = (payload: DragPayload) => {
    const method = methods.get(payload.methodId);
    return guide?.accepts(method?.operation ?? payload.methodId, payload.arity, method?.initialArguments);
  };

  const selectPayload = (payload: DragPayload) => {
    if (!busy && methods.get(payload.methodId)?.introduces &&
        (!guide?.active || (guide.waitingForIntro && acceptsGuidedDrop(payload)))) {
      clearSelection();
      const goal = pendingGoal();
      if (goal) requestTacticInstall(goal.id, payload.methodId, payload.arity);
      return;
    }
    if (busy || guide?.active) return;
    if (selectedBlock && selectedBlock.methodId === payload.methodId && selectedBlock.kind === payload.kind) {
      clearSelection();
    } else {
      selectedBlock = payload;
      selectedCanvasNode = null;
      renderSelectionHighlights();
    }
  };

  // Drag Manager
  const dragManager = new PointerDragManager({
    getCandidates: (payload: DragPayload): DropCandidate[] => {
      if (busy) return [];
      if (guide?.active && !acceptsGuidedDrop(payload)) return [];
      const candidates: DropCandidate[] = [];
      if (payload.kind === "tactic") {
        board.querySelectorAll<HTMLElement>(".proof-link[data-line-for]").forEach(el => {
          if (isLocked(el.dataset.lineFor!)) return;
          if (methods.get(payload.methodId)?.introduces && el.dataset.lineFor !== pendingGoal()?.id) return;
          candidates.push({
            element: el,
            // The exact guide highlights the open goal and its short line together.
            hitArea: guide?.active && payload.methodId === "exact" && el.classList.contains("proof-stub")
              ? el.parentElement! : el,
            kind: "tactic",
            targetId: el.dataset.lineFor!,
            label: el.getAttribute("aria-label") ?? "目标接口",
          });
        });
      } else {
        board.querySelectorAll<HTMLElement>(".method-slot[data-slot-index]").forEach(el => {
          const methodEl = el.closest<HTMLElement>(".proof-method[data-method-for]");
          if (!methodEl || isLocked(methodEl.dataset.methodFor!)) return;
          if (guide?.term && Number(el.dataset.slotIndex) !== guide.term.slot) return;
          candidates.push({
            element: el,
            kind: "term",
            targetId: methodEl.dataset.methodFor!,
            slotIndex: Number(el.dataset.slotIndex),
            label: el.getAttribute("aria-label") ?? "参数槽",
          });
        });
      }
      return candidates;
    },
    onDrop: (payload, candidate) => {
      if (isLocked(candidate.targetId) || (payload.sourceSlot && isLocked(payload.sourceSlot.targetId))) return;
      if (guide?.active && (candidate.targetId !== pendingGoal()?.id || !acceptsGuidedDrop(payload))) return;
      const guidedDrop = guide?.active;
      clearSelection();
      if (payload.kind === "tactic" && candidate.kind === "tactic") {
        requestTacticInstall(candidate.targetId, payload.methodId, payload.arity);
        if (guidedDrop) guide?.completeDrop();
      } else if (payload.kind === "term" && candidate.kind === "term" && candidate.slotIndex !== undefined) {
        requestTermInstall(candidate.targetId, candidate.slotIndex, payload.methodId, payload.sourceSlot);
      }
    },
    onInvalidDrop: payload => {
      if (guide?.active && payload.methodId === "exact" && acceptsGuidedDrop(payload)) {
        methodBookHost.querySelector<HTMLElement>('[data-method-id="exact"]')?.focus({preventScroll: true});
        guide.setStatus("请在高亮的目标或短线上松手，也可以按回车键放入 exact。");
        return;
      }
      feedbackMessage.textContent = payload.kind === "tactic"
        ? `方法 ${payload.label} 需要拖到目标右侧的线路上（已回弹，未修改证明）。`
        : `证明项 ${payload.label} 需要拖入已安装方法的空位中（已回弹，未修改证明）。`;
    },
    onClickSelect: selectPayload,
  });

  const clearSelection = () => {
    selectedBlock = null;
    renderSelectionHighlights();
  };

  const renderSelectionHighlights = () => {
    methodBookHost.querySelectorAll<HTMLElement>(".method-item").forEach(el => {
      const active = Boolean(selectedBlock && el.dataset.methodId === selectedBlock.methodId && !selectedBlock.sourceSlot);
      el.setAttribute("aria-pressed", String(active));
      el.classList.toggle("is-selected", active);
    });
    board.querySelectorAll<HTMLElement>(".proof-link[data-line-for]").forEach(el => {
      el.classList.toggle("is-click-eligible", Boolean(selectedBlock?.kind === "tactic") && !isLocked(el.dataset.lineFor!));
    });
    board.querySelectorAll<HTMLElement>(".method-slot[data-slot-index]").forEach(el => {
      el.classList.toggle("is-click-eligible", Boolean(selectedBlock?.kind === "term") && !isLocked(el.closest<HTMLElement>("[data-method-for]")!.dataset.methodFor!));
    });
    if (selectedBlock) {
      selectionBanner.hidden = false;
      selectionBanner.textContent = selectedBlock.kind === "tactic"
        ? `已选中方法 ${selectedBlock.label}（${selectedBlock.arity} 个空位）——请点击目标右侧线路安装，按 Esc 取消。`
        : `已选中证明项 ${selectedBlock.label}——请点击方法中的空位放入，按 Esc 取消。`;
    } else {
      selectionBanner.hidden = true;
    }
  };

  const setLinkedHover = (targetId: string | null) => {
    linkedHoverTarget = targetId;
    board.querySelectorAll<HTMLElement>("[data-goal-id]").forEach(el => {
      el.classList.toggle("is-linked-hover", Boolean(targetId && el.dataset.goalId === targetId));
    });
  };

  // Upstream guard
  const withUpstreamGuard = (targetId: string, description: string, action: () => void) => {
    if (busy || isLocked(targetId)) return;
    const affected = affectedDownstreamSteps(current().steps, targetId);
    if (affected > 0) {
      pendingUpstream = { targetId, affectedCount: affected, description, apply: action };
      renderUpstreamBar();
      return;
    }
    pendingUpstream = null;
    upstreamBar.hidden = true;
    action();
  };

  const renderUpstreamBar = () => {
    if (!pendingUpstream) {
      upstreamBar.hidden = true;
      return;
    }
    const pending = pendingUpstream;
    upstreamBar.hidden = false;
    const text = element("span", "upstream-confirm-text", `${pending.description}将撤回其后的 ${pending.affectedCount} 步已验证证明，是否继续？`);
    const confirmBtn = element("button", "toolbar-btn toolbar-btn-primary", "确认修改");
    confirmBtn.type = "button";
    confirmBtn.addEventListener("click", () => {
      const fn = pending.apply;
      pendingUpstream = null;
      upstreamBar.hidden = true;
      fn();
    });
    const cancelBtn = element("button", "toolbar-btn", "取消");
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => {
      pendingUpstream = null;
      upstreamBar.hidden = true;
    });
    upstreamBar.replaceChildren(text, confirmBtn, cancelBtn);
    confirmBtn.focus();
  };

  const rollbackToTarget = (targetId: string): TreeState => {
    forgetProof(level.id);
    const state = current();
    const stepIndex = state.steps.findIndex(step => step.targetId === targetId);
    if (stepIndex < 0) return state;
    const keptSteps = state.steps.slice(0, stepIndex);
    const keptTargets = new Set(keptSteps.map(s => s.targetId));
    const keptNodes = state.nodes.filter(node => node.id === exercise.rootGoal.id || (node.parentId && keptTargets.has(node.parentId)));
    const reopenedNodes = keptNodes.map(node =>
      node.id === targetId ? { ...node, open: true, method: null, arguments: [] } : { ...node },
    );
    return { ok: true, complete: false, nodes: reopenedNodes, steps: keptSteps, diagnostics: [], source: state.source };
  };

  const commitDraftEdit = (
    targetId: string,
    nextDraft: Draft | null,
    extraClear?: { targetId: string; slotIndex: number },
  ) => {
    if (isLocked(targetId) || (extraClear && isLocked(extraClear.targetId))) return;
    serviceError = null;
    retryBtn.hidden = true;
    lastErrorRaw = null;
    errorTargetId = null;

    let baseState = current();
    if (baseState.steps.some(step => step.targetId === targetId)) {
      baseState = rollbackToTarget(targetId);
      drafts = new Map();
    } else {
      drafts = new Map([...drafts.entries()].map(([k, v]) => [k, { methodId: v.methodId, slots: [...v.slots] }]));
    }

    if (extraClear && extraClear.targetId !== targetId) {
      const srcDraft = drafts.get(extraClear.targetId);
      if (srcDraft) srcDraft.slots[extraClear.slotIndex] = null;
    }

    if (nextDraft) drafts.set(targetId, nextDraft);
    else drafts.delete(targetId);

    history.push(baseState, drafts);

    if (nextDraft && nextDraft.slots.every(slot => slot !== null)) {
      render();
      void submitStep(targetId, nextDraft, baseState.steps);
    } else {
      feedbackMessage.textContent = nextDraft
        ? "把证明项拖入空位；填满后自动检查。"
        : "已移除方法。将方法拖到目标右侧的线路上，再填入证明项。";
      render();
    }
  };

  const requestTacticInstall = (targetId: string, methodId: string, arity: number) => {
    const method = methods.get(methodId);
    if (!method || method.kind !== "tactic") return;
    if (method.introduces && targetId !== pendingGoal()?.id) return;
    withUpstreamGuard(targetId, `替换为 ${method.label}`, () => {
      commitDraftEdit(targetId, { methodId, slots: method.introduces ? [method.introduces] : Array.from({ length: arity }, () => null) });
      scrollGoalIntoViewIfNeeded(targetId);
    });
  };

  const requestTermInstall = (
    targetId: string,
    slotIndex: number,
    termId: string,
    sourceSlot?: { targetId: string; slotIndex: number },
  ) => {
    if (isLocked(targetId) || (sourceSlot && isLocked(sourceSlot.targetId))) return;
    if (guide?.active && (guide.term?.id !== termId || guide.term.slot !== slotIndex || busy)) return;
    const term = methods.get(termId);
    if (!term || term.kind !== "term") return;
    const state = current();
    const accepted = state.steps.find(s => s.targetId === targetId);
    const existing = drafts.get(targetId) ?? (accepted ? { methodId: accepted.methodId, slots: [...accepted.arguments] } : null);
    if (!existing) return;
    if (sourceSlot && sourceSlot.targetId === targetId && sourceSlot.slotIndex === slotIndex) return;
    withUpstreamGuard(targetId, `修改参数为 ${term.label}`, () => {
      const updatedSlots = [...existing.slots];
      if (sourceSlot && sourceSlot.targetId === targetId) updatedSlots[sourceSlot.slotIndex] = null;
      updatedSlots[slotIndex] = termId;
      commitDraftEdit(targetId, { methodId: existing.methodId, slots: updatedSlots }, sourceSlot);
      // The final slot advances only after Lean accepts the complete step.
      if (updatedSlots.includes(null)) guide?.completeDrop();
    });
  };

  const requestArityChange = (targetId: string, nextArity: number) => {
    if (guide?.active) return;
    const state = current();
    const accepted = state.steps.find(s => s.targetId === targetId);
    const existing = drafts.get(targetId) ?? (accepted ? { methodId: accepted.methodId, slots: [...accepted.arguments] } : null);
    if (!existing || existing.slots.length === nextArity) return;
    withUpstreamGuard(targetId, `切换为 ${nextArity} 个空位`, () => {
      const updatedSlots = Array.from({ length: nextArity }, (_, i) => existing.slots[i] ?? null);
      commitDraftEdit(targetId, { methodId: existing.methodId, slots: updatedSlots });
    });
  };

  const requestRemoveMethod = (targetId: string) => {
    if (guide?.active) return;
    withUpstreamGuard(targetId, "移除此方法", () => {
      selectedCanvasNode = null;
      commitDraftEdit(targetId, null);
    });
  };

  const requestClearSlot = (targetId: string, slotIndex: number) => {
    if (guide?.active) return;
    const state = current();
    const accepted = state.steps.find(s => s.targetId === targetId);
    const existing = drafts.get(targetId) ?? (accepted ? { methodId: accepted.methodId, slots: [...accepted.arguments] } : null);
    if (!existing || existing.slots[slotIndex] === null) return;
    withUpstreamGuard(targetId, "清空空位", () => {
      const updatedSlots = [...existing.slots];
      updatedSlots[slotIndex] = null;
      commitDraftEdit(targetId, { methodId: existing.methodId, slots: updatedSlots });
    });
  };

  const submitStep = async (targetId: string, draft: Draft, priorSteps: ProofStep[]) => {
    if (draft.slots.some(slot => slot === null)) return;
    const mySeq = ++requestSeq;
    const step: ProofStep = { targetId, methodId: draft.methodId, arguments: draft.slots as string[] };
    busy = true;
    checkingTargetId = targetId;
    errorTargetId = null;
    lastErrorRaw = null;
    serviceError = null;
    retryBtn.hidden = true;
    feedbackMessage.textContent = "Lean 正在验证…";
    if (guide?.term) guide.setStatus(`Lean 正在检查 ${formatStep(step, methods)}…`);
    if (guide?.waitingForIntro) guide.setStatus("Lean 正在检查新假设…");
    render();

    try {
      const prevNodeIds = new Set(current().nodes.map(n => n.id));
      const state = await applyTreeStep(level.id, priorSteps, step);
      if (mySeq !== requestSeq) return;
      busy = false;
      checkingTargetId = null;
      if (state.ok) {
        drafts.delete(targetId);
        history.replaceCurrent(state, drafts);
        const gid = state.nodes.find(n => !prevNodeIds.has(n.id))?.id;
        if (state.complete) {
          rememberProof(level.id, state.steps, exercise.practiceLevelId);
          feedbackMessage.textContent = "Lean 证明检查通过，所有目标已解决。";
        } else {
          feedbackMessage.textContent = "Lean 已应用方法，请继续处理右侧目标。";
        }
        const advanceGuide =
          (guide?.term && step.targetId === exercise.rootGoal.id
            && (step.methodId === "apply" || (step.methodId === "exact" && state.complete))
            && step.arguments[guide.term.slot] === guide.term.id) ||
          (guide?.waitingForIntro && methods.get(step.methodId)?.operation === "intro" && Boolean(gid));
        render(gid);
        if (advanceGuide) guide?.completeVerification();
        if (gid) requestAnimationFrame(() => scrollGoalIntoViewIfNeeded(gid));
      } else {
        errorTargetId = targetId;
        lastErrorRaw = state.diagnostics.map(item => item.data).join("\n");
        feedbackMessage.textContent = "Lean 检查未通过：\n" + lastErrorRaw;
        if (guide?.term || guide?.waitingForIntro) guide.setStatus(feedbackMessage.textContent);
        render();
      }
    } catch (error) {
      if (mySeq !== requestSeq) return;
      busy = false;
      checkingTargetId = null;
      errorTargetId = targetId;
      const msg = errorText(error);
      serviceError = { message: msg, retry: () => void submitStep(targetId, draft, priorSteps) };
      feedbackMessage.textContent = msg;
      if (guide?.term) guide.setStatus(`${msg} 请重新拖入 ${guide.term.id} 重试。`);
      if (guide?.waitingForIntro) guide.setStatus(`${msg} 请再次点击 intro 重试。`);
      retryBtn.hidden = false;
      render();
    }
  };

  const restoreSnapshot = (snapshot: { state: TreeState; drafts: [string, Draft][] }) => {
    requestSeq++;
    busy = false;
    checkingTargetId = null;
    errorTargetId = null;
    lastErrorRaw = null;
    serviceError = null;
    retryBtn.hidden = true;
    pendingUpstream = null;
    upstreamBar.hidden = true;
    drafts = new Map(snapshot.drafts);
    if (snapshot.state.complete) rememberProof(level.id, snapshot.state.steps, exercise.practiceLevelId);
    else forgetProof(level.id);
    feedbackMessage.textContent = snapshot.state.complete
      ? "Lean 证明检查通过，所有目标已解决。"
      : "已恢复历史步骤。";
    render();
  };

  const performUndo = () => {
    if (busy || guide?.active) return;
    const snap = history.undo();
    if (snap) restoreSnapshot(snap);
  };

  const performRedo = () => {
    if (busy || guide?.active) return;
    const snap = history.redo();
    if (!snap) return;
    restoreSnapshot(snap);
    // A rejected edit has a full draft but no verified step. Recheck it on redo.
    for (const [id, draft] of drafts) {
      if (draft.slots.every(slot => slot !== null)) {
        void submitStep(id, draft, snap.state.steps);
        break;
      }
    }
  };

  const performReset = () => {
    if (guide?.active || !initialState) return;
    requestSeq++;
    busy = false;
    checkingTargetId = null;
    errorTargetId = null;
    lastErrorRaw = null;
    serviceError = null;
    retryBtn.hidden = true;
    pendingUpstream = null;
    upstreamBar.hidden = true;
    selectedBlock = null;
    selectedCanvasNode = null;
    drafts = new Map();
    forgetProof(level.id);
    history.reset(initialState);
    feedbackMessage.textContent = "将方法拖到目标右侧的线路上，再填入证明项。";
    render();
    requestAnimationFrame(() => fitCanvas());
  };

  options?.onRegisterReset?.(performReset);

  // Global keyboard shortcuts
  const handleGlobalKeyDown = (event: KeyboardEvent) => {
    if (guide?.active) return;
    const activeEl = document.activeElement as HTMLElement | null;
    const inTextInput = Boolean(activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA" || activeEl.isContentEditable));
    if (inTextInput) return;

    if (event.code === "Space" && document.activeElement === canvasViewport) {
      canvasViewport.classList.add("is-space-pan");
      event.preventDefault();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) performRedo();
      else performUndo();
      return;
    }
    if (event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "y") {
      event.preventDefault();
      performRedo();
      return;
    }
    if (event.key === "Escape") {
      if (pendingUpstream) { pendingUpstream = null; upstreamBar.hidden = true; return; }
      if (selectedBlock) { clearSelection(); return; }
      if (selectedCanvasNode) { selectedCanvasNode = null; render(); }
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && selectedCanvasNode && !busy) {
      event.preventDefault();
      if (selectedCanvasNode.slotIndex !== undefined) requestClearSlot(selectedCanvasNode.targetId, selectedCanvasNode.slotIndex);
      else requestRemoveMethod(selectedCanvasNode.targetId);
    }
  };
  const handleGlobalKeyUp = (event: KeyboardEvent) => {
    if (event.code === "Space") {
      canvasViewport.classList.remove("is-space-pan");
    }
  };
  const signal = options?.signal;
  bindProofShortcuts(window, signal, handleGlobalKeyDown, handleGlobalKeyUp, () => {
    requestSeq++;
    dragManager.destroy();
  });

  // Render subtle step explanation (shown when subgoal appears or error occurs)
  const renderStepNote = () => {
    const state = current();
    if (!lastErrorRaw && state.steps.length === 0) {
      stepNoteEl.hidden = true;
      return;
    }
    if (state.complete) {
      stepNoteEl.hidden = true;
      return;
    }
    const exp = explainProofState(state, drafts, methods, lastErrorRaw, exercise.explanations);
    stepNoteEl.hidden = false;
    stepNoteEl.className = `step-note-box explain-${exp.tone}`;
    stepNoteEl.replaceChildren(
      element("strong", "explain-title", exp.title),
      element("p", "explain-body", exp.body),
    );
    if (lastErrorRaw) {
      const details = element("details", "raw-diagnostic-details");
      details.append(
        element("summary", "", "展开 Lean 原始诊断"),
        element("pre", "info-diagnostic", lastErrorRaw),
      );
      stepNoteEl.append(details);
    }
  };

  // Render on-demand Drawer (Lean Info)
  const renderDrawer = () => {
    if (!initialState) return;
    drawerBtns.forEach((btn, key) => btn.setAttribute("aria-pressed", String(key === activeDrawer)));
    if (!activeDrawer) {
      drawerHost.hidden = true;
      return;
    }
    drawerHost.hidden = false;
    const state = current();

    if (activeDrawer === "info") {
      const wrap = element("div", "lean-info-panel-body");
      // Keep the completed commands on the tree only, including when Info was already open.
      if (!state.complete) {
        const exp = explainProofState(state, drafts, methods, lastErrorRaw, exercise.explanations);
        const explainBox = element("div", `explain-box explain-${exp.tone}`);
        explainBox.append(element("strong", "explain-title", exp.title), element("p", "explain-body", exp.body));
        wrap.append(explainBox);
      }
      const openGoals = state.nodes.filter(n => n.open);
      if (openGoals.length) {
        for (const goal of openGoals) wrap.append(element("pre", "info-goal", `${goal.context}\n⊢ ${goal.expression}`));
      } else if (state.complete) {
        const solved = element("p", "goals-solved-badge", "无剩余目标（Goals accomplished）");
        solved.prepend(icon("check"));
        wrap.append(solved);
      }
      drawerHost.replaceChildren(element("h3", "drawer-title", "Lean Info"), wrap);
    }
  };

  // Completion card
  const renderCompletionCard = () => {
    const state = current();
    if (!state.complete) {
      completionCard.hidden = true;
      return;
    }
    completionCard.hidden = false;
    const usedMethods = [...new Set(state.steps.map(s => methods.get(s.methodId)?.label ?? s.methodId))];

    const head = element("div", "completion-head");
    const mark = element("span", "completion-icon");
    mark.append(icon("check"));
    const textWrap = element("div", "");
    textWrap.append(
      element("h3", "completion-title", exercise.practiceLevelId ? "本题通过！" : "证明完成！Lean 最终验证通过"),
      element("p", "completion-sub", `本次使用了 ${usedMethods.join("、")}（共 ${state.steps.length} 步）`),
    );
    head.append(mark, textWrap);

    const actions = element("div", "completion-actions");
    const retryChallenge = element("button", "toolbar-btn", "重新挑战");
    retryChallenge.type = "button";
    retryChallenge.addEventListener("click", () => performReset());
    actions.append(retryChallenge);

    const nextId = exercise.practiceLevelId ?? exercise.nextLevelId;
    if (nextId && options?.onNavigate) {
      const nextBtn = element("button", "check-button next-code-level", exercise.nextLabel ?? "进入下一关");
      nextBtn.type = "button";
      nextBtn.addEventListener("click", () => {
        if (current().complete) options.onNavigate?.(nextId);
      });
      actions.append(nextBtn);
    }
    completionCard.replaceChildren(head);
    if (exercise.completionNote) {
      const note = markdownView(exercise.completionNote);
      note.classList.add("completion-note");
      completionCard.append(note);
    }
    completionCard.append(actions);
  };

  // Main Tree Render
  const render = (newlyCreatedGoalId?: string) => {
    board.replaceChildren();
    board.setAttribute("aria-busy", String(busy));
    undoBtn.disabled = !history.canUndo() || busy;
    redoBtn.disabled = !history.canRedo() || busy;

    const state = current();

    // The active Lean goal owns the context. Keep the last one visible on success.
    const context = (state.nodes.find(n => n.open) ?? state.nodes.at(-1))?.context ?? "";
    const goal = pendingGoal()?.expression ?? "";
    if (contextPre.dataset.context !== context || contextPre.dataset.goal !== goal) {
      contextPre.dataset.goal = goal;
      contextPre.dataset.context = context;
      contextPre.replaceChildren();
      for (const [index, line] of context.split("\n").entries()) {
        const span = element("span", "proof-context-line", line);
        span.dataset.contextLine = String(index);
        contextPre.append(span, document.createTextNode("\n"));
      }
      if (hasIntro) {
        const visible = visibleProofMethods(exercise.methods, context, goal);
        if (selectedBlock && !visible.has(selectedBlock.methodId)) selectedBlock = null;
        methodBookHost.querySelectorAll<HTMLElement>(".method-item").forEach(item => {
          item.hidden = !visible.has(item.dataset.methodId!);
        });
      }
    }

    const build = (id: string): HTMLElement => {
      const node = state.nodes.find(item => item.id === id)!;
      const locked = isLocked(id);
      const branch = element("div", "proof-branch");
      branch.dataset.goalId = id;
      if (linkedHoverTarget === id) branch.classList.add("is-linked-hover");
      branch.addEventListener("mouseenter", () => setLinkedHover(id));
      branch.addEventListener("mouseleave", () => setLinkedHover(null));

      const target = element("div", "proof-goal");
      target.dataset.targetId = id;
      if (id === newlyCreatedGoalId) target.classList.add("is-new-goal");
      target.style.backgroundColor = typeColor(exercise.goalVisualTypeKey!, colors);
      const expression = element("code", "goal-expression", node.expression);
      if (id === exercise.rootGoal.id && exercise.guide?.some(step => step.focus === "premise")) {
        const premise = outerPremise(node.expression);
        if (premise) expression.replaceChildren(
          element("span", "goal-premise", premise), node.expression.slice(premise.length),
        );
      }
      target.append(expression);

      const accepted = state.steps.find(step => step.targetId === id);
      const draft = drafts.get(id) ?? (accepted ? { methodId: accepted.methodId, slots: [...accepted.arguments] } : null);
      const children = state.nodes.filter(item => item.parentId === id);

      const line = element("div", "proof-link");
      line.dataset.lineFor = id;
      line.tabIndex = locked ? -1 : 0;
      line.setAttribute("role", "button");
      line.setAttribute("aria-disabled", String(locked));
      line.title = locked ? "引导步骤已锁定" : draft ? "拖入或点击以替换此方法" : "将方法拖到线路上";
      line.setAttribute("aria-label", draft ? `替换 ${node.expression} 右侧的方法` : `在 ${node.expression} 右侧线路安装方法`);
      if (!draft) line.classList.add("proof-stub");

      const activateLine = () => {
        if (busy || locked) return;
        if (selectedBlock?.kind === "tactic") {
          const picked = selectedBlock;
          clearSelection();
          requestTacticInstall(id, picked.methodId, picked.arity);
        }
      };
      line.addEventListener("click", activateLine);
      line.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activateLine();
        }
      });

      branch.append(target, line);

      if (draft) {
        const method = methods.get(draft.methodId)!;
        const isChecking = checkingTargetId === id;
        const isError = errorTargetId === id;
        const isVerified = Boolean(accepted && !drafts.has(id));
        const installed = element("div", "installed-method proof-method");
        if (isVerified) installed.classList.add("is-verified");
        else if (isError) installed.classList.add("is-error");
        else if (isChecking) installed.classList.add("is-checking");
        else installed.classList.add("is-draft");
        if (selectedCanvasNode?.targetId === id && selectedCanvasNode.slotIndex === undefined) {
          installed.classList.add("is-node-selected");
        }
        installed.dataset.methodFor = id;
        installed.tabIndex = locked ? -1 : 0;
        installed.dataset.locked = String(locked);
        if (locked) installed.title = "引导步骤已锁定";
        installed.style.backgroundColor = categoryColor("operation", colors);
        installed.addEventListener("click", event => {
          if (locked) return;
          if ((event.target as HTMLElement).closest(".method-slot, button")) return;
          selectedCanvasNode = { targetId: id };
          render();
        });
        installed.addEventListener("focus", () => setLinkedHover(id));
        installed.addEventListener("blur", () => setLinkedHover(null));

        const top = element("div", "installed-method-head");
        top.append(element("code", "installed-method-name", method.label));

        const controls = element("div", "installed-method-controls");
        if (!method.introduces && method.maxArguments !== 1) controls.append(arityStepper(method.label, draft.slots.length, next => requestArityChange(id, next), busy || Boolean(guide?.active) || locked, method.maxArguments));

        const removeBtn = element("button", "node-remove-btn", "×");
        removeBtn.type = "button";
        removeBtn.setAttribute("aria-label", `移除 ${method.label}`);
        removeBtn.title = "移除方法 (Delete)";
        removeBtn.disabled = busy || Boolean(guide?.active) || locked;
        removeBtn.addEventListener("click", event => {
          event.stopPropagation();
          requestRemoveMethod(id);
        });
        controls.append(removeBtn);

        if (locked) top.prepend(icon("lock"));
        top.append(controls);
        installed.append(top);

        const slots = element("div", "method-slots");
        draft.slots.forEach((term, index) => {
          const slot = element("div", `method-slot ${term ? "is-filled" : "is-empty"}`);
          if (method.introduces) {
            slot.textContent = method.introduces;
            slot.style.backgroundColor = categoryColor("proof", colors);
            slot.classList.add("assumption-name");
            slots.append(slot);
            return;
          }
          slot.dataset.slotIndex = String(index);
          slot.tabIndex = locked ? -1 : 0;
          slot.setAttribute("role", "button");
          slot.setAttribute("aria-disabled", String(locked));
          slot.style.backgroundColor = categoryColor(term ? "proof" : "placeholder", colors);
          slot.setAttribute("aria-label", `${method.label} 的第 ${index + 1} 个空位${term ? `，当前为 ${methods.get(term)?.label ?? term}` : ""}`);
          if (selectedCanvasNode?.targetId === id && selectedCanvasNode.slotIndex === index) {
            slot.classList.add("is-node-selected");
          }

          if (term) {
            const label = methods.get(term)?.label ?? term;
            slot.append(element("code", "slot-term-label", label));
            const clearBtn = element("button", "slot-clear-btn", "×");
            clearBtn.type = "button";
            clearBtn.setAttribute("aria-label", `清空第 ${index + 1} 个空位`);
            clearBtn.disabled = busy || Boolean(guide?.active) || locked;
            clearBtn.addEventListener("click", event => {
              event.stopPropagation();
              requestClearSlot(id, index);
            });
            slot.append(clearBtn);
            if (!locked) dragManager.attachSource(slot, () => busy ? null : ({
              methodId: term,
              kind: "term",
              label,
              arity: 1,
              backgroundColor: categoryColor("proof", colors),
              sourceSlot: { targetId: id, slotIndex: index },
            }));
          } else {
            slot.append(element("span", "slot-placeholder", "空位"));
          }

          const activateSlot = () => {
            if (busy || locked) return;
            if (selectedBlock?.kind === "term") {
              const picked = selectedBlock;
              clearSelection();
              requestTermInstall(id, index, picked.methodId, picked.sourceSlot);
            } else if (term) {
              selectedCanvasNode = { targetId: id, slotIndex: index };
              render();
            }
          };
          slot.addEventListener("click", event => {
            if ((event.target as HTMLElement).closest(".slot-clear-btn")) return;
            activateSlot();
          });
          slot.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              activateSlot();
            }
          });
          slots.append(slot);
        });
        installed.append(slots);

        if (accepted && isVerified) {
          installed.append(element("p", "goal-state", `已应用 ${node.method}`));
        }
        branch.append(installed);

        if (!accepted) {
          const tail = element("div", "proof-link proof-stub proof-tail");
          tail.setAttribute("aria-label", "方法尚未通过 Lean 检查");
          tail.title = "填满空位并通过 Lean 检查后，才能获得后续目标";
          branch.append(tail);
        }
      }

      if (children.length) {
        const list = element("div", "proof-children");
        if (children.length === 1) list.classList.add("single-child");
        children.forEach(child => list.append(build(child.id)));
        branch.append(list);
      }
      return branch;
    };

    board.append(build(exercise.rootGoal.id));
    renderStepNote();
    renderCompletionCard();
    renderDrawer();
    renderSelectionHighlights();
  };

  // Load initial state from real Lean
  const load = async () => {
    feedbackMessage.textContent = "正在读取 Lean 证明目标…";
    retryBtn.hidden = true;
    try {
      const state = await getTreeState(level.id);
      if (signal?.aborted) return;
      initialState = structuredClone(state);
      history.reset(state);
      methodBookHost.replaceChildren(
        methodBook(exercise.methods, colors, true, false, {
          dragManager,
          getSelected: () => selectedBlock,
          onArityChange: (id, arity) => {
            if (selectedBlock?.methodId !== id) return;
            selectedBlock.arity = arity;
            renderSelectionHighlights();
          },
          onSelect: payload => {
            // Keyboard activation of the highlighted source uses the same single destination as dragging.
            if (!guide?.active || methods.get(payload.methodId)?.introduces) return selectPayload(payload);
            const goal = pendingGoal();
            if (busy || !goal || !acceptsGuidedDrop(payload)) return;
            if (payload.kind === "tactic") {
              requestTacticInstall(goal.id, payload.methodId, payload.arity);
              guide.completeDrop();
            } else if (guide.term) {
              requestTermInstall(goal.id, guide.term.slot, payload.methodId);
            }
          },
        }),
      );
      feedbackMessage.textContent = hasIntro
        ? "将方法拖到当前目标右侧的短线上。也可以点击 intro 卡片直接引入假设。"
        : "将方法拖到目标右侧的线路上，再填入证明项。";
      render();
      if (exercise.guide?.length && !guide) {
        // The required source must be reachable even if the book changed during the request.
        sidebar.querySelector<HTMLButtonElement>('[aria-expanded="false"].atlas-toggle')?.click();
        sidebar.querySelector<HTMLButtonElement>('.book-tab:last-child[aria-pressed="false"]')?.click();
        guide = proofGuide(exercise.guide, focus => {
          if (focus === "none") return [];
          if (focus === "premise") {
            const premise = board.querySelector<HTMLElement>(".goal-premise") ?? board.querySelector<HTMLElement>(".proof-goal");
            return premise ? [premise] : [];
          }
          if (focus === "intro") return [
            methodBookHost.querySelector<HTMLElement>("[data-introduces]:not([hidden])"),
            board.querySelector<HTMLElement>(`.proof-link[data-line-for="${CSS.escape(pendingGoal()?.id ?? "")}"]`),
          ].filter((el): el is HTMLElement => Boolean(el));
          if (focus === "hypothesis") {
            const hypothesis = contextPre.querySelector<HTMLElement>(".proof-context-line:last-of-type");
            return hypothesis ? [hypothesis] : [];
          }
          if (focus === "assumptions") return [
            contextPre,
            board.querySelector<HTMLElement>(`.proof-goal[data-target-id="${CSS.escape(pendingGoal()?.id ?? "")}"]`),
          ].filter((el): el is HTMLElement => Boolean(el));
          if (focus === "proof" && hasIntro) return [
            methodBookHost.querySelector<HTMLElement>('.method-item-term:not([hidden])'),
            ...Array.from(board.querySelectorAll<HTMLElement>(".proof-stub")),
          ].filter((el): el is HTMLElement => Boolean(el));
          if (focus === "apply" || focus === "exact") return [
            methodBookHost.querySelector<HTMLElement>(`[data-method-id="${focus}"]`),
            board.querySelector<HTMLElement>(`.proof-branch[data-goal-id="${CSS.escape(exercise.rootGoal.id)}"]`),
          ].filter((el): el is HTMLElement => Boolean(el));
          if (focus === "exact_hp" || (focus === "exact_h" && methods.get("exact")?.initialArguments === 2)) {
            const second = focus === "exact_hp";
            return [
              methodBookHost.querySelector<HTMLElement>(`[data-method-id="${second ? "hp" : "h"}"]`),
              board.querySelector<HTMLElement>(`.method-slot[data-slot-index="${second ? 1 : 0}"]`),
            ].filter((el): el is HTMLElement => Boolean(el));
          }
          if (focus === "apply_h" || focus === "exact_h") return [
            methodBookHost.querySelector<HTMLElement>('[data-method-id="h"]'),
            board.querySelector<HTMLElement>(`.proof-method[data-method-for="${CSS.escape(exercise.rootGoal.id)}"]`),
          ].filter((el): el is HTMLElement => Boolean(el));
          if (focus === "current_goal" || focus === "assumption") {
            const pending = pendingGoal();
            return [
              focus === "assumption" ? contextPre.querySelector<HTMLElement>(".proof-context-line:last-of-type")
                : contextPre.querySelector<HTMLElement>('[data-context-line="2"]'),
              pending ? board.querySelector<HTMLElement>(`.proof-goal[data-target-id="${CSS.escape(pending.id)}"]`) : null,
            ].filter((el): el is HTMLElement => Boolean(el));
          }
          const index = {propositions: 0, implication: 1, proof: 2}[focus];
          const line = contextPre.querySelector<HTMLElement>(`[data-context-line="${index}"]`);
          return line ? [line] : [];
        }, signal, () => {
          // A guided final proof must still reset to its original, unsolved goal.
          if (current().complete) {
            render();
            completionCard.scrollIntoView({block: "nearest"});
            return;
          }
          // Preserve exactly the steps already checked by Lean, not later player work.
          for (const step of current().steps) lockedTargets.add(step.targetId);
          initialState = structuredClone(current());
          drafts = new Map();
          history.reset(initialState);
          selectedCanvasNode = null;
          clearSelection();
          render();
          methodBookHost.querySelector<HTMLElement>(".method-item:not([hidden])")?.focus({preventScroll: true});
        }, {label: `${level.title}引导`});
      }
    } catch (error) {
      if (signal?.aborted) return;
      const msg = errorText(error);
      serviceError = { message: msg, retry: () => void load() };
      feedbackMessage.textContent = msg;
      retryBtn.hidden = false;
    }
  };

  void load();
  return shell;
}
