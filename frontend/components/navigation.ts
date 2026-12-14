import { getIntroduction } from "../api.js";
import type { Catalog, Chapter } from "../navigation-model.js";
import { isAvailable, layoutNodes } from "../navigation-model.js";
import { errorText } from "../presentation.js";
import { element } from "./dom.js";
import { markdownView } from "./markdown.js";
import { enableChapterCarousel } from "./chapter-carousel.js";

export function chapterSelector(catalog: Catalog, open: (chapter: Chapter) => void): HTMLElement {
  const main = element("main", "chapter-page");
  const header = element("div", "chapter-page-head");
  header.append(
    element("p", "eyebrow", "LEAN LOGIC"),
    element("h1", "", "选择章节"),
    element("p", "chapter-subtitle", "通过交互式证明树与受控 Lean 代码，从基础命题逐步过渡到形式化证明。"),
  );
  main.append(header);

  const strip = element("div", "chapter-strip");
  strip.setAttribute("aria-label", "章节选择器");
  strip.tabIndex = 0;
  const cards: HTMLButtonElement[] = [];
  catalog.chapters.forEach((chapter, index) => {
    const card = element("button", "chapter-card");
    card.type = "button";
    const meta = element("div", "chapter-card-meta");
    meta.append(
      element("span", "chapter-index", String(index + 1).padStart(2, "0")),
      element("span", "chapter-count", chapter.nodes.length ? `${chapter.nodes.length} 个关卡` : "筹备中"),
    );
    card.append(
      meta,
      element("h2", "", chapter.title),
      element("p", "chapter-desc", chapter.description || "敬请期待后续章节内容。"),
    );
    card.addEventListener("click", () => open(chapter));
    strip.append(card);
    cards.push(card);
  });
  enableChapterCarousel(strip, cards);
  main.append(strip);
  return main;
}

export function chapterTree(chapter: Chapter, catalog: Catalog, enter: (id: string) => void): HTMLElement {
  const main = element("main", "chapter-tree");
  const title = element("div", "tree-heading");
  const legend = element("div", "map-legend");
  legend.append(
    element("span", "legend-item legend-completed", "已完成"),
    element("span", "legend-item legend-available", "可挑战"),
    element("span", "legend-item legend-locked", "未解锁"),
  );
  const titleLeft = element("div", "tree-heading-text");
  titleLeft.append(element("h1", "", chapter.title), element("p", "", "选择可进入的关卡查看介绍，或按前置路径逐步解锁。"));
  title.append(titleLeft, legend);

  const workspace = element("div", "tree-workspace");
  const panel = element("aside", "introduction-panel");
  panel.setAttribute("aria-label", "关卡介绍");
  panel.setAttribute("aria-live", "polite");
  panel.hidden = true;

  const viewport = element("div", "tree-viewport");
  viewport.setAttribute("aria-label", "关卡前置关系图");
  const stage = element("div", "tree-stage");
  const positions = layoutNodes(chapter.nodes);
  if (chapter.nodes.some(node => node.rightOf)) {
    stage.style.minWidth = `${Math.max(680, chapter.nodes.length * 220)}px`;
  }

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  for (const node of chapter.nodes) {
    const to = positions.get(node.id)!;
    const nodeUnlocked = isAvailable(node, catalog.completedLevelIds);
    for (const prerequisite of node.prerequisites) {
      const from = positions.get(prerequisite)!;
      const line = document.createElementNS(svg.namespaceURI, "line");
      for (const [key, value] of Object.entries({ x1: from.x, y1: from.y, x2: to.x, y2: to.y })) {
        line.setAttribute(key, String(value));
      }
      line.setAttribute("vector-effect", "non-scaling-stroke");
      if (nodeUnlocked) line.setAttribute("class", "edge-unlocked");
      else line.setAttribute("class", "edge-locked");
      svg.append(line);
    }
  }
  stage.append(svg);

  const nodeTitleMap = new Map(chapter.nodes.map(n => [n.id, n.title]));
  let selection = 0;
  const buttons: HTMLButtonElement[] = [];

  chapter.nodes.forEach((node, index) => {
    const position = positions.get(node.id)!;
    const available = isAvailable(node, catalog.completedLevelIds);
    const completed = catalog.completedLevelIds.includes(node.id);
    const statusKey = !available ? "locked" : completed ? "completed" : "available";
    const statusLabel = !available ? "未解锁" : completed ? "✓ 已完成" : "可挑战";

    const wrapper = element("div", `tree-node tree-node-${statusKey}`);
    wrapper.dataset.status = statusKey;
    wrapper.style.left = `${position.x}%`;
    wrapper.style.top = `${position.y}%`;

    const button = element("button", "node-circle", node.label ?? String(index + 1));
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

    wrapper.append(
      button,
      element("span", "node-title", node.title),
      element("span", `node-status status-${statusKey}`, statusLabel),
    );
    if (!available && missing.length) {
      wrapper.append(element("span", "node-prereq-hint", `需先完成：${missing.join("、")}`));
    }

    buttons.push(button);
    button.addEventListener("click", async () => {
      if (!isAvailable(node, catalog.completedLevelIds)) return;
      const current = ++selection;
      buttons.forEach(other => other.setAttribute("aria-pressed", String(other === button)));
      panel.hidden = false;
      workspace.classList.add("has-introduction");
      const close = element("button", "text-button", "关闭介绍");
      close.type = "button";
      close.addEventListener("click", () => {
        selection++;
        panel.hidden = true;
        workspace.classList.remove("has-introduction");
        button.setAttribute("aria-pressed", "false");
        button.focus();
      });
      panel.replaceChildren(close, element("p", "", "正在加载介绍…"));
      panel.setAttribute("aria-busy", "true");
      try {
        const source = await getIntroduction(node.id);
        if (current !== selection) return;
        const open = element("button", "check-button", "进入关卡");
        open.type = "button";
        open.addEventListener("click", () => enter(node.id));
        panel.replaceChildren(close, markdownView(source), open);
      } catch (error) {
        if (current !== selection) return;
        panel.replaceChildren(close, element("p", "", `无法加载介绍。${errorText(error)}`));
      } finally {
        if (current === selection) panel.setAttribute("aria-busy", "false");
      }
    });
    stage.append(wrapper);
  });

  viewport.append(stage);
  workspace.append(panel, viewport);
  main.append(title, workspace);
  return main;
}
