import { chapterPlate, icon } from "./graphics.js";
import { getIntroduction } from "../api.js";
import type { Catalog, Chapter } from "../navigation-model.js";
import { isAvailable, layoutNodes } from "../navigation-model.js";
import { errorText } from "../presentation.js";
import { element } from "./dom.js";
import { markdownView } from "./markdown.js";
import { enableChapterCarousel } from "./chapter-carousel.js";

export function chapterSelector(catalog: Catalog, open: (chapter: Chapter) => void, initialChapterId?: string): HTMLElement {
  const main = element("main", "chapter-page");
  const header = element("div", "chapter-page-head");
  header.append(
    element("h1", "", "选择章节"),
    element("p", "chapter-subtitle", "通过交互式证明树与受控 Lean 代码，从基础命题逐步过渡到形式化证明。"),
  );
  main.append(header);

  const strip = element("div", "chapter-strip");
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", "章节选择器，可用左右方向键切换章节");
  strip.tabIndex = 0;
  const cards: HTMLButtonElement[] = [];
  const position = element("div", "chapter-position");
  position.setAttribute("aria-hidden", "true");
  catalog.chapters.forEach((chapter, index) => {
    const card = element("button", "chapter-card");
    card.type = "button";
    card.dataset.plate = String(index % 3);
    position.append(element("span"));
    const meta = element("div", "chapter-card-meta");
    meta.append(
      element("span", "chapter-index", String(index + 1).padStart(2, "0")),
      element("span", "chapter-count", chapter.nodes.length ? `${chapter.nodes.length} 个关卡` : "筹备中"),
    );
    const cover = element("div", "chapter-cover");
    cover.append(meta, chapterPlate(index));
    const copy = element("div", "chapter-copy");
    copy.append(
      element("h2", "", chapter.title),
      element("p", "chapter-desc", chapter.description || "敬请期待后续章节内容。"),
    );
    const arrow = element("span", "chapter-arrow");
    arrow.append(icon("forward"));
    card.append(cover, copy, arrow);
    strip.append(card);
    cards.push(card);
  });
  const initialIndex = Math.max(0, catalog.chapters.findIndex(chapter => chapter.id === initialChapterId));
  const carousel = enableChapterCarousel(strip, cards, index => {
    Array.from(position.children).forEach((dot, i) => dot.classList.toggle("current", i === index));
  }, initialIndex);
  cards.forEach((card, index) => card.addEventListener("click", () => {
    if (carousel?.canEnter(index)) open(catalog.chapters[index]!);
    else carousel?.center(index);
  }));
  main.append(strip, position);
  return main;
}

export function chapterTree(chapter: Chapter, catalog: Catalog, enter: (id: string) => void): HTMLElement {
  const main = element("main", "chapter-tree");
  const title = element("div", "tree-heading");
  const legend = element("div", "map-legend");
  legend.append(
    element("span", "legend-item legend-completed", "已完成"),
    element("span", "legend-item legend-available", "可挑战"),
  );
  if (!catalog.unlockAll) legend.append(element("span", "legend-item legend-locked", "未解锁"));
  const titleLeft = element("div", "tree-heading-text");
  titleLeft.append(element("h1", "", chapter.title));
  title.append(titleLeft);
  if (!chapter.nodes.length) {
    const empty = element("div", "empty-chapter");
    empty.append(chapterPlate(catalog.chapters.indexOf(chapter)), element("h2", "", "本章暂无关卡"));
    main.append(title, empty);
    return main;
  }
  titleLeft.append(element("p", "", catalog.unlockAll
    ? "测试模式下可直接进入任意关卡。"
    : "选择关卡查看介绍。完成前置关卡后，即可解锁下一关。"));
  title.append(legend);
  const workspace = element("div", "tree-workspace");
  const panel = element("aside", "introduction-panel");
  panel.setAttribute("aria-label", "关卡介绍");
  panel.setAttribute("aria-live", "polite");
  panel.inert = true;
  panel.setAttribute("aria-hidden", "true");
  const panelViewport = element("div", "introduction-viewport");
  panelViewport.append(panel);

  const viewport = element("div", "tree-viewport");
  viewport.setAttribute("aria-label", "关卡前置关系画布，可拖动平移和缩放");
  viewport.tabIndex = 0;
  const stage = element("div", "tree-stage");
  const positions = layoutNodes(chapter.nodes);
  const points = Array.from(positions.values());
  const center = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const dx = 50 - center(points.map(point => point.x));
  const dy = 50 - center(points.map(point => point.y));
  for (const point of points) { point.x += dx; point.y += dy; }
  const rows = new Set(points.map(point => point.y));
  const columns = Math.max(...Array.from(rows, y => points.filter(p => p.y === y).length));
  // Leave space for two-line locked cards and their prerequisite text.
  const sortedRows = [...rows].sort((a, b) => a - b);
  const rowGap = Math.min(...sortedRows.slice(1).map((y, i) => y - sortedRows[i]!));
  const rowSpacing = catalog.unlockAll ? 140 : 164;
  stage.style.minHeight = `${Math.max(360, rows.size * 155, rowSpacing * 100 / rowGap)}px`;
  stage.style.minWidth = `${Math.max(320, (columns + 1) * 260)}px`;

  // Interactive pan & zoom state for the level-map canvas
  let panX = 0;
  let panY = 0;
  let zoom = 1;
  let suppressNodeClickUntil = 0;

  const zoomReadout = element("span", "map-zoom-readout", "100%");
  const applyTransform = () => {
    stage.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;
    viewport.style.backgroundPosition = `${panX}px ${panY}px`;
    const gridStep = Math.max(12, Math.round(24 * zoom));
    viewport.style.backgroundSize = `${gridStep}px ${gridStep}px`;
    zoomReadout.textContent = `${Math.round(zoom * 100)}%`;
    viewport.dataset.pan = `${Math.round(panX)},${Math.round(panY)}`;
    viewport.dataset.zoom = zoom.toFixed(2);
  };

  const setZoom = (next: number, focalClientX?: number, focalClientY?: number) => {
    centered = false;
    const clamped = Math.max(0.5, Math.min(1.8, Math.round(next * 100) / 100));
    if (focalClientX !== undefined && focalClientY !== undefined) {
      const rect = viewport.getBoundingClientRect();
      const rx = focalClientX - rect.left;
      const ry = focalClientY - rect.top;
      const ratio = clamped / zoom;
      panX = rx - (rx - panX) * ratio;
      panY = ry - (ry - panY) * ratio;
    } else {
      const rect = viewport.getBoundingClientRect();
      const rx = rect.width / 2;
      const ry = rect.height / 2;
      const ratio = clamped / zoom;
      panX = rx - (rx - panX) * ratio;
      panY = ry - (ry - panY) * ratio;
    }
    zoom = clamped;
    applyTransform();
  };

  let centered = true;
  const resetView = () => {
    centered = true;
    const spread = Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x));
    const contentWidth = stage.offsetWidth * spread / 100 + 232;
    zoom = Math.min(1, viewport.clientWidth / contentWidth, viewport.clientHeight / stage.offsetHeight);
    panX = (viewport.clientWidth - stage.offsetWidth * zoom) / 2;
    panY = (viewport.clientHeight - stage.offsetHeight * zoom) / 2;
    applyTransform();
  };

  let panGesture: {
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
    moved: boolean;
  } | null = null;

  viewport.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement | null)?.closest(".map-canvas-controls")) return;
    panGesture = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originPanX: panX,
      originPanY: panY,
      moved: false,
    };
  });

  viewport.addEventListener("pointermove", event => {
    if (!panGesture || event.pointerId !== panGesture.pointerId) return;
    const dx = event.clientX - panGesture.startX;
    const dy = event.clientY - panGesture.startY;
    if (!panGesture.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      panGesture.moved = true;
      viewport.classList.add("is-panning");
      try { viewport.setPointerCapture(event.pointerId); } catch {}
    }
    event.preventDefault();
    centered = false;
    panX = panGesture.originPanX + dx;
    panY = panGesture.originPanY + dy;
    applyTransform();
  });

  const endPan = (event: PointerEvent) => {
    if (!panGesture || event.pointerId !== panGesture.pointerId) return;
    const wasMoved = panGesture.moved;
    panGesture = null;
    viewport.classList.remove("is-panning");
    if (viewport.hasPointerCapture(event.pointerId)) {
      try { viewport.releasePointerCapture(event.pointerId); } catch {}
    }
    if (wasMoved) suppressNodeClickUntil = performance.now() + 250;
  };
  viewport.addEventListener("pointerup", endPan);
  viewport.addEventListener("pointercancel", endPan);
  viewport.addEventListener("lostpointercapture", event => {
    if (event.target === viewport) endPan(event);
  });
  viewport.addEventListener("click", event => {
    if (event.detail > 0 && performance.now() < suppressNodeClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  viewport.addEventListener("wheel", event => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      setZoom(zoom + (event.deltaY < 0 ? 0.08 : -0.08), event.clientX, event.clientY);
    } else {
      centered = false;
      panX -= event.deltaX;
      panY -= event.deltaY;
      applyTransform();
    }
  }, { passive: false });

  viewport.addEventListener("keydown", event => {
    if (event.target !== viewport) return;
    if (event.key.startsWith("Arrow")) centered = false;
    const step = 48;
    if (event.key === "ArrowLeft") { event.preventDefault(); panX += step; applyTransform(); }
    else if (event.key === "ArrowRight") { event.preventDefault(); panX -= step; applyTransform(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); panY += step; applyTransform(); }
    else if (event.key === "ArrowDown") { event.preventDefault(); panY -= step; applyTransform(); }
    else if (event.key === "+" || event.key === "=") { event.preventDefault(); setZoom(zoom + 0.12); }
    else if (event.key === "-") { event.preventDefault(); setZoom(zoom - 0.12); }
    else if (event.key === "0") { event.preventDefault(); resetView(); }
  });

  const controls = element("div", "map-canvas-controls");
  controls.setAttribute("role", "toolbar");
  controls.setAttribute("aria-label", "画布视角控制");
  const zoomOutBtn = element("button", "subtle-btn subtle-btn-icon", "−");
  zoomOutBtn.type = "button";
  zoomOutBtn.setAttribute("aria-label", "缩小关卡地图");
  zoomOutBtn.addEventListener("click", () => setZoom(zoom - 0.15));
  const zoomInBtn = element("button", "subtle-btn subtle-btn-icon", "+");
  zoomInBtn.type = "button";
  zoomInBtn.setAttribute("aria-label", "放大关卡地图");
  zoomInBtn.addEventListener("click", () => setZoom(zoom + 0.15));
  const resetBtn = element("button", "subtle-btn map-reset-view", "重置视角");
  resetBtn.prepend(icon("fit"));
  resetBtn.type = "button";
  resetBtn.addEventListener("click", () => resetView());
  controls.append(zoomOutBtn, zoomReadout, zoomInBtn, resetBtn);
  applyTransform();

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  for (const node of chapter.nodes) {
    const to = positions.get(node.id)!;
    const nodeUnlocked = catalog.unlockAll || isAvailable(node, catalog.completedLevelIds);
    for (const prerequisite of node.prerequisites) {
      const from = positions.get(prerequisite)!;
      const line = document.createElementNS(svg.namespaceURI, "line");
      for (const [key, value] of Object.entries({ x1: from.x, y1: from.y, x2: to.x, y2: to.y })) {
        line.setAttribute(key, String(value));
      }
      line.setAttribute("vector-effect", "non-scaling-stroke");
      if (catalog.completedLevelIds.includes(node.id)) line.setAttribute("class", "edge-completed");
      else if (nodeUnlocked) line.setAttribute("class", "edge-unlocked");
      else line.setAttribute("class", "edge-locked");
      svg.append(line);
    }
  }
  stage.append(svg);

  const nodeTitleMap = new Map(chapter.nodes.map(n => [n.id, n.title]));
  let selection = 0;
  const buttons: HTMLButtonElement[] = [];
  const closeIntroduction = (button: HTMLButtonElement) => {
    selection++;
    panel.inert = true;
    panel.setAttribute("aria-hidden", "true");
    panel.setAttribute("aria-busy", "false");
    workspace.classList.remove("has-introduction");
    button.setAttribute("aria-pressed", "false");
    button.focus({preventScroll: true});
  };

  chapter.nodes.forEach((node, index) => {
    const position = positions.get(node.id)!;
    const available = catalog.unlockAll || isAvailable(node, catalog.completedLevelIds);
    const completed = catalog.completedLevelIds.includes(node.id);
    const statusKey = !available ? "locked" : completed ? "completed" : "available";
    const statusLabel = !available ? "未解锁" : completed ? "已完成" : "可挑战";

    const wrapper = element("div", `tree-node tree-node-${statusKey}`);
    wrapper.dataset.status = statusKey;
    wrapper.style.left = `${position.x}%`;
    wrapper.style.top = `${position.y}%`;

    const number = node.label ?? String(index + 1);
    const button = element("button", "node-circle", number);
    if (number.length > 3) button.classList.add("node-circle-compact");
    button.type = "button";
    button.dataset.levelId = node.id;
    button.dataset.status = statusKey;
    button.disabled = !available;

    const missing = node.prerequisites
      .filter(id => !catalog.completedLevelIds.includes(id))
      .map(id => nodeTitleMap.get(id) ?? id);

    button.setAttribute(
      "aria-label",
      `${node.title}，${available ? (completed ? "已完成，可进入" : "可进入") : `未解锁，需先完成 ${missing.join("、")}`}`,
    );
    button.setAttribute("aria-pressed", "false");

    const status = element("span", `node-status status-${statusKey}`, statusLabel);
    status.prepend(icon(!available ? "lock" : completed ? "check" : "forward"));
    const label = node.label && node.title.startsWith(`第 ${node.label} 关：`)
      ? node.title.slice(`第 ${node.label} 关：`.length) : node.title;
    wrapper.append(button, element("span", "node-title", label), status);
    if (!available && missing.length) {
      wrapper.append(element("span", "node-prereq-hint", `需先完成：${missing.join("、")}`));
    }

    buttons.push(button);
    button.addEventListener("click", async () => {
      if (!available) return;
      if (button.getAttribute("aria-pressed") === "true") {
        closeIntroduction(button);
        return;
      }
      const current = ++selection;
      buttons.forEach(other => other.setAttribute("aria-pressed", String(other === button)));
      panel.inert = false;
      panel.setAttribute("aria-hidden", "false");
      workspace.classList.add("has-introduction");
      const close = element("button", "text-button", "关闭介绍");
      close.prepend(icon("close"));
      close.type = "button";
      close.addEventListener("click", () => closeIntroduction(button));
      panel.replaceChildren(close, element("p", "", "正在加载介绍…"));
      close.focus({preventScroll: true});
      panel.setAttribute("aria-busy", "true");
      try {
        const source = await getIntroduction(node.id);
        if (current !== selection) return;
        const open = element("button", "check-button", "进入关卡");
        open.append(icon("forward"));
        open.type = "button";
        open.addEventListener("click", () => enter(node.id));
        const keepFocus = document.activeElement === close;
        panel.replaceChildren(close, markdownView(source), open);
        panel.scrollTop = 0;
        if (keepFocus) close.focus({preventScroll: true});
      } catch (error) {
        if (current !== selection) return;
        panel.replaceChildren(close, element("p", "", `无法加载介绍。${errorText(error)}`));
      } finally {
        if (current === selection) panel.setAttribute("aria-busy", "false");
      }
    });
    stage.append(wrapper);
  });

  const resize = new ResizeObserver(() => {
    if (!viewport.isConnected) resize.disconnect();
    else if (centered) resetView();
  });
  resize.observe(viewport);
  viewport.append(stage, controls);
  workspace.append(panelViewport, viewport);
  main.append(title, workspace);
  // Fit after mounting, before the browser captures the incoming screen.
  queueMicrotask(() => { if (viewport.isConnected) resetView(); });
  return main;
}
