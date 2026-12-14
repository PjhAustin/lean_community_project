import type { Atlas, Colors, Level, ProofMethod, ProofStep, TreeState } from "../models.js";
import { applyTreeStep, getTreeState } from "../api.js";
import { errorText } from "../presentation.js";
import { element } from "./dom.js";
import { categoryColor, typeColor } from "../color-resolver.js";
import { arityStepper, methodBook } from "./method-book.js";
import { PointerDragManager, type DragPayload, type DropCandidate } from "./drag-manager.js";
import {
  affectedDownstreamSteps,
  buildCodePreview,
  explainProofState,
  ProofHistory,
  type Draft,
} from "./proof-history.js";
import { forgetProof, rememberProof } from "../proof-memory.js";

export interface LiveTreeOptions {
  referenceState?: TreeState;
  atlas?: Atlas;
  onNavigate?: (id: string) => void;
  onRegisterReset?: (resetFn: () => void) => void;
}

interface PendingUpstreamAction {
  targetId: string;
  affectedCount: number;
  description: string;
  apply: () => void;
}

function buildReadOnlyTree(level: Level, colors: Colors, state: TreeState): HTMLElement {
  const exercise = level.tree!;
  const methods = new Map(exercise.methods.map(m => [m.id, m]));
  const root = element("section", "tree-exercise live-tree read-only-tree");
  const context = element("pre", "proof-context", state.nodes[0]?.context ?? "");
  const board = element("div", "proof-board live-proof-board");
  board.setAttribute("aria-label", "从左到右的证明树");

  const build = (id: string): HTMLElement => {
    const node = state.nodes.find(item => item.id === id)!;
    const branch = element("div", "proof-branch");
    branch.dataset.goalId = id;

    const target = element("div", "proof-goal");
    target.dataset.targetId = id;
    target.style.backgroundColor = typeColor(exercise.goalVisualTypeKey!, colors);
    target.append(element("code", "goal-expression", node.expression));

    const accepted = state.steps.find(step => step.targetId === id);
    const children = state.nodes.filter(item => item.parentId === id);

    const line = element("div", "proof-link");
    line.title = "只读证明连接";
    line.setAttribute("aria-label", "证明连接");
    line.setAttribute("role", "group");
    if (!accepted) line.classList.add("proof-stub");

    branch.append(target, line);

    if (accepted) {
      const method = methods.get(accepted.methodId)!;
      const installed = element("div", "installed-method proof-method is-verified");
      installed.dataset.methodFor = id;
      installed.style.backgroundColor = categoryColor("operation", colors);

      const top = element("div", "installed-method-head");
      top.append(
        element("code", "installed-method-name", method.label),
        element("span", "read-only-arity", `${accepted.arguments.length} 个空位`),
      );
      installed.append(top);

      const slots = element("div", "method-slots");
      accepted.arguments.forEach((term, index) => {
        const slot = element("div", "method-slot is-filled", methods.get(term)?.label ?? term);
        slot.dataset.slotIndex = String(index);
        slot.style.backgroundColor = categoryColor("proof", colors);
        slot.setAttribute("aria-label", `${method.label} 的第 ${index + 1} 个空位`);
        slots.append(slot);
      });
      installed.append(slots);
      installed.append(element("p", "goal-state", `已应用 ${node.method}`));
      branch.append(installed);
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
  const note = element("p", "exercise-feedback", "第二关本次构建的证明树（只读）。");
  root.append(element("p", "readonly-prompt", exercise.prompt), context, board, note);
  return root;
}

export function liveTreeView(level: Level, colors: Colors, options?: LiveTreeOptions): HTMLElement {
  if (options?.referenceState) {
    return buildReadOnlyTree(level, colors, options.referenceState);
  }

  const exercise = level.tree!;
  const methods = new Map<string, ProofMethod>(exercise.methods.map(m => [m.id, m]));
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
  let newlyCreatedGoalId: string | null = null;
  let revealedHints = 0;
  let activeLeftBook: "图鉴册" | "方法册" = "方法册";
  let leftCollapsed = false;
  let activeDrawer: "code" | "hints" | "info" | null = null;
  let panX = 0;
  let panY = 0;
  let zoom = 1;
  let spacePressed = false;
  let initialState: TreeState | null = null;

  const current = (): TreeState => history.current().state;

  // Root shell matches the clean 2-column atlas-shell structure in the reference screenshot
  const shell = element("div", "atlas-shell tree-exercise live-tree");
  shell.dataset.collapsed = "false";

  // LEFT SIDEBAR: 图鉴册 | 方法册
  const sidebar = element("aside", "atlas-sidebar");
  sidebar.setAttribute("aria-label", "图鉴册与方法册");
  const sidebarContent = element("div", "atlas-content");
  sidebarContent.id = "atlas-content";

  const bookTabs = element("div", "book-tabs");
  const bookTabBtns: HTMLButtonElement[] = [];
  for (const name of ["图鉴册", "方法册"] as const) {
    const btn = element("button", "book-tab", name);
    btn.type = "button";
    btn.addEventListener("click", () => {
      activeLeftBook = name;
      updateLeftSidebar();
    });
    bookTabBtns.push(btn);
    bookTabs.append(btn);
  }

  const sidebarHeading = element("h2", "atlas-heading", "方法册");
  const atlasPages = element("div", "atlas-pages");
  const methodBookHost = element("div", "method-book-host");

  const renderAtlasGroups = () => {
    atlasPages.replaceChildren();
    if (!options?.atlas) {
      atlasPages.append(element("p", "empty-hint", "图鉴暂不可用。"));
      return;
    }
    for (const group of options.atlas.groups) {
      const btn = element("button", "atlas-group", group.label);
      btn.style.backgroundColor = typeColor(group.visualTypeKey, colors);
      btn.type = "button";
      btn.addEventListener("click", () => {
        const back = element("button", "text-button atlas-back", "返回一级");
        back.type = "button";
        back.addEventListener("click", () => {
          renderAtlasGroups();
          atlasPages.querySelector("button")?.focus();
        });
        const title = element("h3", "atlas-group-title", group.label);
        title.tabIndex = -1;
        const list = element("ul", "atlas-entries");
        for (const entry of group.entries) {
          const item = element("li", "atlas-entry");
          item.style.backgroundColor = typeColor(entry.visualTypeKey, colors);
          item.append(element("code", "", entry.label));
          list.append(item);
        }
        atlasPages.replaceChildren(back, title, list);
        title.focus();
      });
      atlasPages.append(btn);
    }
  };
  renderAtlasGroups();

  const leftToggle = element("button", "atlas-toggle", "‹");
  leftToggle.type = "button";
  leftToggle.setAttribute("aria-expanded", "true");
  leftToggle.setAttribute("aria-controls", sidebarContent.id);
  leftToggle.addEventListener("click", () => {
    leftCollapsed = !leftCollapsed;
    updateLeftSidebar();
  });

  sidebarContent.append(bookTabs, sidebarHeading, atlasPages, methodBookHost);
  sidebar.append(sidebarContent, leftToggle);

  const updateLeftSidebar = () => {
    shell.dataset.collapsed = String(leftCollapsed);
    sidebarContent.hidden = leftCollapsed;
    leftToggle.textContent = leftCollapsed ? "›" : "‹";
    leftToggle.setAttribute("aria-expanded", String(!leftCollapsed));
    sidebarHeading.textContent = activeLeftBook;
    atlasPages.hidden = activeLeftBook !== "图鉴册";
    methodBookHost.hidden = activeLeftBook !== "方法册";
    bookTabBtns.forEach(btn => btn.setAttribute("aria-pressed", String(btn.textContent === activeLeftBook)));
    const label = `${leftCollapsed ? "展开" : "收起"}${activeLeftBook}`;
    leftToggle.setAttribute("aria-label", label);
    leftToggle.title = label;
  };
  updateLeftSidebar();

  // RIGHT MAIN STAGE: Clean, airy white layout matching the screenshot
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
  undoBtn.type = "button";
  undoBtn.title = "撤销 (⌘/Ctrl+Z)";
  undoBtn.disabled = true;
  undoBtn.addEventListener("click", () => performUndo());

  const redoBtn = element("button", "subtle-btn", "重做");
  redoBtn.type = "button";
  redoBtn.title = "重做 (⌘/Ctrl+Shift+Z)";
  redoBtn.disabled = true;
  redoBtn.addEventListener("click", () => performRedo());

  const zoomOutBtn = element("button", "subtle-btn subtle-btn-icon", "−");
  zoomOutBtn.type = "button";
  zoomOutBtn.setAttribute("aria-label", "缩小画布");
  zoomOutBtn.addEventListener("click", () => setZoom(zoom - 0.12));

  const zoomLabel = element("span", "zoom-readout", "100%");

  const zoomInBtn = element("button", "subtle-btn subtle-btn-icon", "+");
  zoomInBtn.type = "button";
  zoomInBtn.setAttribute("aria-label", "放大画布");
  zoomInBtn.addEventListener("click", () => setZoom(zoom + 0.12));

  const fitBtn = element("button", "subtle-btn", "适配画布");
  fitBtn.type = "button";
  fitBtn.addEventListener("click", () => fitCanvas());

  const drawerBtns = new Map<"code" | "hints" | "info", HTMLButtonElement>();
  const drawerSpecs: { key: "code" | "hints" | "info"; label: string }[] = [
    { key: "code", label: "代码预览" },
    { key: "hints", label: "提示" },
    { key: "info", label: "Lean Info" },
  ];
  for (const spec of drawerSpecs) {
    const btn = element("button", "subtle-btn drawer-toggle-btn", spec.label);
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

  // On-demand Drawer (Code Preview / Hints / Lean Info)
  const drawerHost = element("div", "tree-drawer");
  drawerHost.hidden = true;

  const codeLinesHost = element("div", "code-preview-lines");
  const hintsList = [
    "先看目标：我们要证明的是 Q。已知 h : P → Q（如果有 P 就能得到 Q）和 hp : P。",
    "两步法：将 1 个空位的 apply 拖到目标 Q 右侧线路上，再把 h 拖入空位；新目标变成 P 后，再对其使用 exact hp。",
    "一步法：也可以把 exact 切换为 2 个空位，拖到目标 Q 右侧线路上，依次填入 h 和 hp（对应 exact h hp）。",
  ];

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

  // Canvas Pan & Zoom
  const applyCanvasTransform = () => {
    canvasTransform.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    canvasViewport.dataset.zoom = zoom.toFixed(2);
    canvasViewport.dataset.pan = `${Math.round(panX)},${Math.round(panY)}`;
  };
  applyCanvasTransform();

  const setZoom = (next: number, focalClientX?: number, focalClientY?: number) => {
    const clamped = Math.max(0.5, Math.min(1.8, Math.round(next * 100) / 100));
    if (focalClientX !== undefined && focalClientY !== undefined) {
      const rect = canvasViewport.getBoundingClientRect();
      const rx = focalClientX - rect.left;
      const ry = focalClientY - rect.top;
      const ratio = clamped / zoom;
      panX = rx - (rx - panX) * ratio;
      panY = ry - (ry - panY) * ratio;
    }
    zoom = clamped;
    applyCanvasTransform();
  };

  const fitCanvas = () => {
    const vpW = canvasViewport.clientWidth;
    const vpH = canvasViewport.clientHeight;
    const contentW = board.scrollWidth || 220;
    const contentH = board.scrollHeight || 120;
    if (!vpW || !vpH) return;
    if (contentW <= vpW - 24 && contentH <= vpH - 24) {
      zoom = 1;
      panX = 0;
      panY = 0;
    } else {
      const scaleX = (vpW - 32) / Math.max(contentW, 1);
      const scaleY = (vpH - 32) / Math.max(contentH, 1);
      zoom = Math.max(0.55, Math.min(1, Math.min(scaleX, scaleY)));
      panX = 8;
      panY = Math.max(0, (vpH - contentH * zoom) / 2 - 12);
    }
    applyCanvasTransform();
  };

  const scrollGoalIntoViewIfNeeded = (goalId: string) => {
    const el = board.querySelector<HTMLElement>(`.proof-goal[data-target-id="${CSS.escape(goalId)}"]`);
    if (!el) return;
    const vpRect = canvasViewport.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const margin = 36;
    let dx = 0;
    let dy = 0;
    if (elRect.right > vpRect.right - margin) dx = (vpRect.right - margin) - elRect.right;
    else if (elRect.left < vpRect.left + margin) dx = (vpRect.left + margin) - elRect.left;
    if (elRect.bottom > vpRect.bottom - margin) dy = (vpRect.bottom - margin) - elRect.bottom;
    else if (elRect.top < vpRect.top + margin) dy = (vpRect.top + margin) - elRect.top;
    if (dx !== 0 || dy !== 0) {
      panX += dx;
      panY += dy;
      applyCanvasTransform();
    }
  };

  // Canvas pointer pan (blank area or Space+drag)
  let panDrag: { pointerId: number; startX: number; startY: number; originPanX: number; originPanY: number } | null = null;
  canvasViewport.addEventListener("pointerdown", event => {
    if (event.button !== 0 || dragManager.isDragging()) return;
    const target = event.target as HTMLElement;
    const isInteractive = Boolean(target.closest(".proof-goal, .proof-method, .proof-link[data-line-for], button, select"));
    if (isInteractive && !spacePressed) return;
    event.preventDefault();
    canvasViewport.focus({ preventScroll: true });
    panDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originPanX: panX, originPanY: panY };
    canvasViewport.classList.add("is-panning");
    try { canvasViewport.setPointerCapture(event.pointerId); } catch {}
  });
  canvasViewport.addEventListener("pointermove", event => {
    if (!panDrag || event.pointerId !== panDrag.pointerId) return;
    panX = panDrag.originPanX + (event.clientX - panDrag.startX);
    panY = panDrag.originPanY + (event.clientY - panDrag.startY);
    applyCanvasTransform();
  });
  const endPan = (event: PointerEvent) => {
    if (!panDrag || event.pointerId !== panDrag.pointerId) return;
    if (canvasViewport.hasPointerCapture(event.pointerId)) {
      try { canvasViewport.releasePointerCapture(event.pointerId); } catch {}
    }
    panDrag = null;
    canvasViewport.classList.remove("is-panning");
  };
  canvasViewport.addEventListener("pointerup", endPan);
  canvasViewport.addEventListener("pointercancel", endPan);

  canvasViewport.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      setZoom(zoom + (event.deltaY < 0 ? 0.08 : -0.08), event.clientX, event.clientY);
    } else if (Math.abs(event.deltaX) > 0 || zoom !== 1 || panX !== 0 || panY !== 0) {
      event.preventDefault();
      panX -= event.deltaX;
      panY -= event.deltaY;
      applyCanvasTransform();
    }
  }, { passive: false });

  // Drag Manager
  const dragManager = new PointerDragManager({
    getCandidates: (payload: DragPayload): DropCandidate[] => {
      if (busy) return [];
      const candidates: DropCandidate[] = [];
      if (payload.kind === "tactic") {
        board.querySelectorAll<HTMLElement>(".proof-link[data-line-for]").forEach(el => {
          candidates.push({
            element: el,
            kind: "tactic",
            targetId: el.dataset.lineFor!,
            label: el.getAttribute("aria-label") ?? "目标接口",
          });
        });
      } else {
        board.querySelectorAll<HTMLElement>(".method-slot[data-slot-index]").forEach(el => {
          const methodEl = el.closest<HTMLElement>(".proof-method[data-method-for]");
          if (!methodEl) return;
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
      clearSelection();
      if (payload.kind === "tactic" && candidate.kind === "tactic") {
        requestTacticInstall(candidate.targetId, payload.methodId, payload.arity);
      } else if (payload.kind === "term" && candidate.kind === "term" && candidate.slotIndex !== undefined) {
        requestTermInstall(candidate.targetId, candidate.slotIndex, payload.methodId, payload.sourceSlot);
      }
    },
    onInvalidDrop: payload => {
      feedbackMessage.textContent = payload.kind === "tactic"
        ? `方法 ${payload.label} 需要拖到目标右侧的线路上（已回弹，未修改证明）。`
        : `证明项 ${payload.label} 需要拖入已安装方法的空位中（已回弹，未修改证明）。`;
    },
    onClickSelect: payload => {
      if (busy) return;
      if (selectedBlock && selectedBlock.methodId === payload.methodId && selectedBlock.kind === payload.kind) {
        clearSelection();
      } else {
        selectedBlock = payload;
        selectedCanvasNode = null;
        renderSelectionHighlights();
      }
    },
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
      el.classList.toggle("is-click-eligible", Boolean(selectedBlock?.kind === "tactic"));
    });
    board.querySelectorAll<HTMLElement>(".method-slot[data-slot-index]").forEach(el => {
      el.classList.toggle("is-click-eligible", Boolean(selectedBlock?.kind === "term"));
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
    codeLinesHost.querySelectorAll<HTMLElement>(".code-preview-line").forEach(el => {
      el.classList.toggle("is-linked-hover", Boolean(targetId && el.dataset.targetId === targetId));
    });
  };

  // Upstream guard
  const withUpstreamGuard = (targetId: string, description: string, action: () => void) => {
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
        ? "把 h、hp 拖入空位；填满后自动检查。"
        : "已移除方法。将方法拖到目标右侧的线路上，再填入 h 或 hp。";
      render();
    }
  };

  const requestTacticInstall = (targetId: string, methodId: string, arity: number) => {
    const method = methods.get(methodId);
    if (!method || method.kind !== "tactic") return;
    withUpstreamGuard(targetId, `替换为 ${method.label}`, () => {
      commitDraftEdit(targetId, { methodId, slots: Array.from({ length: arity }, () => null) });
    });
  };

  const requestTermInstall = (
    targetId: string,
    slotIndex: number,
    termId: string,
    sourceSlot?: { targetId: string; slotIndex: number },
  ) => {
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
    });
  };

  const requestArityChange = (targetId: string, nextArity: number) => {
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
    withUpstreamGuard(targetId, "移除此方法", () => {
      selectedCanvasNode = null;
      commitDraftEdit(targetId, null);
    });
  };

  const requestClearSlot = (targetId: string, slotIndex: number) => {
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
    render();

    try {
      const prevNodeIds = new Set(current().nodes.map(n => n.id));
      const state = await applyTreeStep(level.id, priorSteps, step);
      if (mySeq !== requestSeq) return;
      busy = false;
      checkingTargetId = null;
      if (state.ok) {
        drafts.delete(targetId);
        history.push(state, drafts);
        if (state.complete) {
          rememberProof(level.id, state.steps);
          feedbackMessage.textContent = "Lean 证明检查通过，所有目标已解决。";
        } else {
          const created = state.nodes.find(n => !prevNodeIds.has(n.id));
          newlyCreatedGoalId = created?.id ?? null;
          feedbackMessage.textContent = "Lean 已应用方法，请继续处理右侧目标。";
        }
        render();
        if (newlyCreatedGoalId) {
          const gid = newlyCreatedGoalId;
          requestAnimationFrame(() => scrollGoalIntoViewIfNeeded(gid));
        }
      } else {
        errorTargetId = targetId;
        lastErrorRaw = state.diagnostics.map(item => item.data).join("\n");
        feedbackMessage.textContent = "Lean 检查未通过：\n" + lastErrorRaw;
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
    if (snapshot.state.complete) rememberProof(level.id, snapshot.state.steps);
    else forgetProof(level.id);
    feedbackMessage.textContent = snapshot.state.complete
      ? "Lean 证明检查通过，所有目标已解决。"
      : "已恢复历史步骤。";
    render();
  };

  const performUndo = () => {
    const snap = history.undo();
    if (snap) restoreSnapshot(snap);
  };

  const performRedo = () => {
    const snap = history.redo();
    if (snap) restoreSnapshot(snap);
  };

  const performReset = () => {
    if (!initialState) return;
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
    newlyCreatedGoalId = null;
    drafts = new Map();
    forgetProof(level.id);
    history.reset(initialState);
    feedbackMessage.textContent = "将方法拖到目标右侧的线路上，再填入 h 或 hp。";
    render();
    requestAnimationFrame(() => fitCanvas());
  };

  options?.onRegisterReset?.(performReset);

  // Global keyboard shortcuts
  const handleGlobalKeyDown = (event: KeyboardEvent) => {
    if (!shell.isConnected) {
      window.removeEventListener("keydown", handleGlobalKeyDown);
      window.removeEventListener("keyup", handleGlobalKeyUp);
      return;
    }
    const activeEl = document.activeElement as HTMLElement | null;
    const inTextInput = Boolean(activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA" || activeEl.isContentEditable));
    if (inTextInput) return;

    if (event.code === "Space" && document.activeElement === canvasViewport) {
      spacePressed = true;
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
      spacePressed = false;
      canvasViewport.classList.remove("is-space-pan");
    }
  };
  window.addEventListener("keydown", handleGlobalKeyDown);
  window.addEventListener("keyup", handleGlobalKeyUp);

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
    const exp = explainProofState(state, drafts, methods, lastErrorRaw);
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

  // Render on-demand Drawer (Code Preview / Hints / Lean Info)
  const renderDrawer = () => {
    drawerBtns.forEach((btn, key) => btn.setAttribute("aria-pressed", String(key === activeDrawer)));
    if (!activeDrawer) {
      drawerHost.hidden = true;
      return;
    }
    drawerHost.hidden = false;
    const state = current();

    if (activeDrawer === "code") {
      const lines = buildCodePreview(state, drafts, methods, checkingTargetId, errorTargetId);
      codeLinesHost.replaceChildren();
      const statusLabels: Record<string, string> = { header: "", verified: "已验证", draft: "草稿", checking: "检查中", error: "错误" };
      for (const line of lines) {
        const row = element("div", `code-preview-line code-line-${line.status}`);
        if (line.targetId) {
          row.dataset.targetId = line.targetId;
          row.tabIndex = 0;
          row.addEventListener("mouseenter", () => setLinkedHover(line.targetId));
          row.addEventListener("mouseleave", () => setLinkedHover(null));
          row.addEventListener("focus", () => setLinkedHover(line.targetId));
          row.addEventListener("blur", () => setLinkedHover(null));
        }
        if (linkedHoverTarget && line.targetId === linkedHoverTarget) row.classList.add("is-linked-hover");
        row.append(element("span", "code-line-no", String(line.lineNumber)), element("code", "code-line-text", line.text));
        if (statusLabels[line.status]) row.append(element("span", `code-line-badge badge-${line.status}`, statusLabels[line.status]!));
        codeLinesHost.append(row);
      }
      drawerHost.replaceChildren(element("h3", "drawer-title", "代码预览（只读）"), codeLinesHost);
    } else if (activeDrawer === "hints") {
      const head = element("div", "drawer-head");
      head.append(element("h3", "drawer-title", "分级提示"));
      const revealBtn = element("button", "text-button", revealedHints >= hintsList.length ? "已显示全部提示" : `查看提示 (${revealedHints}/${hintsList.length})`);
      revealBtn.type = "button";
      revealBtn.disabled = revealedHints >= hintsList.length;
      revealBtn.addEventListener("click", () => {
        if (revealedHints < hintsList.length) { revealedHints++; renderDrawer(); }
      });
      head.append(revealBtn);
      const body = element("div", "hints-body");
      if (revealedHints === 0) {
        body.append(element("p", "muted-note", "点击右上角按钮逐级展开提示。"));
      } else {
        const ol = element("ol", "hints-list");
        for (let i = 0; i < revealedHints; i++) ol.append(element("li", "", hintsList[i]!));
        body.append(ol);
      }
      drawerHost.replaceChildren(head, body);
    } else if (activeDrawer === "info") {
      const exp = explainProofState(state, drafts, methods, lastErrorRaw);
      const wrap = element("div", "lean-info-panel-body");
      const explainBox = element("div", `explain-box explain-${exp.tone}`);
      explainBox.append(element("strong", "explain-title", exp.title), element("p", "explain-body", exp.body));
      wrap.append(explainBox);
      const openGoals = state.nodes.filter(n => n.open);
      if (openGoals.length) {
        for (const goal of openGoals) wrap.append(element("pre", "info-goal", `${goal.context}\n⊢ ${goal.expression}`));
      } else if (state.complete) {
        wrap.append(element("p", "goals-solved-badge", "✓ 无剩余目标（Goals accomplished）"));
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
    const codeLines = state.steps.map(s => {
      const op = methods.get(s.methodId)?.operation ?? s.methodId;
      const args = s.arguments.map(a => methods.get(a)?.expression ?? a);
      return `  ${op} ${args.join(" ")}`;
    });
    const headerLine = state.source.split("\n").find(l => l.startsWith("example ")) ?? "";

    const head = element("div", "completion-head");
    const icon = element("span", "completion-icon", "✓");
    const textWrap = element("div", "");
    textWrap.append(
      element("h3", "completion-title", "证明完成！Lean 最终验证通过"),
      element("p", "completion-sub", `本次使用了 ${usedMethods.join("、")}（共 ${state.steps.length} 步）`),
    );
    head.append(icon, textWrap);

    const codeBlock = element("pre", "completion-code", `${headerLine}\n${codeLines.join("\n")}`);
    const actions = element("div", "completion-actions");
    const retryChallenge = element("button", "toolbar-btn", "重新挑战");
    retryChallenge.type = "button";
    retryChallenge.addEventListener("click", () => performReset());
    actions.append(retryChallenge);

    if (exercise.nextLevelId && options?.onNavigate) {
      const nextBtn = element("button", "check-button next-code-level", "进入第 2.1 关");
      nextBtn.type = "button";
      nextBtn.addEventListener("click", () => {
        if (current().complete && exercise.nextLevelId) options.onNavigate?.(exercise.nextLevelId);
      });
      actions.append(nextBtn);
    }
    completionCard.replaceChildren(head, codeBlock, actions);
  };

  // Main Tree Render
  const render = () => {
    board.replaceChildren();
    board.setAttribute("aria-busy", String(busy));
    undoBtn.disabled = !history.canUndo() || busy;
    redoBtn.disabled = !history.canRedo() || busy;

    const state = current();

    const build = (id: string): HTMLElement => {
      const node = state.nodes.find(item => item.id === id)!;
      const branch = element("div", "proof-branch");
      branch.dataset.goalId = id;
      if (linkedHoverTarget === id) branch.classList.add("is-linked-hover");
      branch.addEventListener("mouseenter", () => setLinkedHover(id));
      branch.addEventListener("mouseleave", () => setLinkedHover(null));

      const target = element("div", "proof-goal");
      target.dataset.targetId = id;
      if (id === newlyCreatedGoalId) target.classList.add("is-new-goal");
      target.style.backgroundColor = typeColor(exercise.goalVisualTypeKey!, colors);
      target.append(element("code", "goal-expression", node.expression));

      const accepted = state.steps.find(step => step.targetId === id);
      const draft = drafts.get(id) ?? (accepted ? { methodId: accepted.methodId, slots: [...accepted.arguments] } : null);
      const children = state.nodes.filter(item => item.parentId === id);

      const line = element("div", "proof-link");
      line.dataset.lineFor = id;
      line.tabIndex = 0;
      line.setAttribute("role", "button");
      line.title = draft ? "拖入或点击以替换此方法" : "将 apply 或 exact 拖到线路上";
      line.setAttribute("aria-label", draft ? `替换 ${node.expression} 右侧的方法` : `在 ${node.expression} 右侧线路安装方法`);
      if (!draft) line.classList.add("proof-stub");

      const activateLine = () => {
        if (busy) return;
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
        installed.tabIndex = 0;
        installed.style.backgroundColor = categoryColor("operation", colors);
        installed.addEventListener("click", event => {
          if ((event.target as HTMLElement).closest(".method-slot, button")) return;
          selectedCanvasNode = { targetId: id };
          render();
        });
        installed.addEventListener("focus", () => setLinkedHover(id));
        installed.addEventListener("blur", () => setLinkedHover(null));

        const top = element("div", "installed-method-head");
        top.append(element("code", "installed-method-name", method.label));

        const controls = element("div", "installed-method-controls");
        controls.append(arityStepper(method.label, draft.slots.length, next => requestArityChange(id, next), busy));

        const removeBtn = element("button", "node-remove-btn", "×");
        removeBtn.type = "button";
        removeBtn.setAttribute("aria-label", `移除 ${method.label}`);
        removeBtn.title = "移除方法 (Delete)";
        removeBtn.disabled = busy;
        removeBtn.addEventListener("click", event => {
          event.stopPropagation();
          requestRemoveMethod(id);
        });
        controls.append(removeBtn);

        top.append(controls);
        installed.append(top);

        const slots = element("div", "method-slots");
        draft.slots.forEach((term, index) => {
          const slot = element("div", `method-slot ${term ? "is-filled" : "is-empty"}`);
          slot.dataset.slotIndex = String(index);
          slot.tabIndex = 0;
          slot.setAttribute("role", "button");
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
            clearBtn.disabled = busy;
            clearBtn.addEventListener("click", event => {
              event.stopPropagation();
              requestClearSlot(id, index);
            });
            slot.append(clearBtn);
            dragManager.attachSource(slot, () => busy ? null : ({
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
            if (busy) return;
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
      initialState = structuredClone(state);
      history.reset(state);
      contextPre.textContent = state.nodes[0]?.context ?? "";
      methodBookHost.replaceChildren(
        methodBook(exercise.methods, colors, true, false, {
          dragManager,
          getSelected: () => selectedBlock,
          onSelect: payload => {
            if (busy) return;
            if (selectedBlock && selectedBlock.methodId === payload.methodId) clearSelection();
            else {
              selectedBlock = payload;
              renderSelectionHighlights();
            }
          },
        }),
      );
      feedbackMessage.textContent = "将方法拖到目标右侧的线路上，再填入 h 或 hp。";
      render();
    } catch (error) {
      const msg = errorText(error);
      serviceError = { message: msg, retry: () => void load() };
      feedbackMessage.textContent = msg;
      retryBtn.hidden = false;
    }
  };

  void load();
  return shell;
}
