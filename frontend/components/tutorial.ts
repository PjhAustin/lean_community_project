import type { Colors, Level } from "../models.js";
import { moduleColor } from "../color-resolver.js";
import { element } from "./dom.js";
import { markdownView } from "./markdown.js";

let diagramSequence = 0;

/** A configured reading sequence, independent of Lean proof/completion state. */
export function tutorialView(level: Level, colors: Colors, onNavigate?: (id: string) => void): HTMLElement {
  const tutorial = level.tutorial;
  if (!tutorial) throw new Error("Missing tutorial configuration");
  const root = element("article", "tutorial");
  const opened = new Set<string>();
  let pageIndex = 0;
  let observer: ResizeObserver | undefined;

  const render = () => {
    observer?.disconnect();
    const page = tutorial.pages[pageIndex]!;
    root.dataset.page = String(pageIndex + 1);
    const heading = element("h1", "tutorial-title", `（${pageIndex + 1}/${tutorial.pages.length}）${page.title}`);
    heading.tabIndex = -1;
    const prose = markdownView(page.paragraphs.join("\n\n"));
    prose.classList.add("tutorial-prose");
    const viewport = element("div", "tutorial-diagram-viewport");
    viewport.tabIndex = 0;
    viewport.setAttribute("aria-label", "类型关系图，箭头指向对象所属的类型");
    const diagram = element("div", "tutorial-diagram");
    const universe = element("div", "tutorial-universe", tutorial.universeLabel);
    universe.style.gridArea = "1 / 2 / 2 / span 2";
    diagram.append(universe);
    const nodes = new Map<string, HTMLElement>([["universe", universe]]);
    const interactive = new Map<string, {button: HTMLButtonElement; front: HTMLElement; back: HTMLElement; hint: HTMLElement}>();
    const footer = element("footer", "tutorial-footer");
    const status = element("p", "tutorial-status");
    status.setAttribute("role", "status");
    const next = element("button", "check-button tutorial-next", page.buttonLabel);
    next.type = "button";
    const sync = () => {
      const pendingId = page.flipIds.find(id => !opened.has(id));
      for (const [id, item] of interactive) {
        const revealed = opened.has(id);
        const locked = !revealed && id !== pendingId;
        const card = tutorial.cards.find(card => card.id === id)!;
        item.button.disabled = locked;
        item.button.dataset.revealed = String(revealed);
        item.button.dataset.locked = String(locked);
        item.button.setAttribute("aria-pressed", String(revealed));
        item.button.setAttribute("aria-label", revealed ? `${card.expression}，已翻开` : `翻开 ${card.expression} 卡片`);
        item.front.setAttribute("aria-hidden", String(revealed));
        item.back.setAttribute("aria-hidden", String(!revealed));
        item.hint.textContent = locked ? "锁定" : "点击翻开";
        item.button.title = locked ? `请先翻开 ${tutorial.cards.find(card => card.id === pendingId)!.expression}` : "";
      }
      next.disabled = pendingId !== undefined || (pageIndex === tutorial.pages.length - 1 && !onNavigate);
      status.textContent = pendingId ? `请翻开 ${tutorial.cards.find(card => card.id === pendingId)!.expression}` : "全部卡片已翻开";
    };
    for (const id of page.visibleIds) {
      const card = tutorial.cards.find(card => card.id === id)!;
      const isInteractive = page.flipIds.includes(id);
      const node = isInteractive ? element("button", "tutorial-card") : element("div", "tutorial-card tutorial-card-static");
      node.dataset.cardId = id;
      node.dataset.category = card.category;
      node.style.gridArea = `${card.row} / ${card.column} / ${card.row + 1} / span 2`;
      node.style.setProperty("--card-color", moduleColor(card, tutorial.cards, colors));
      nodes.set(id, node);
      if (isInteractive) {
        const button = node as HTMLButtonElement;
        button.type = "button";
        const inner = element("span", "tutorial-card-inner");
        const front = element("span", "tutorial-face tutorial-front");
        const hint = element("span", "tutorial-card-hint");
        front.append(element("span", "tutorial-card-name", card.front), hint);
        const back = element("span", "tutorial-face tutorial-back");
        back.append(element("span", "tutorial-card-name", card.expression), element("span", "tutorial-card-description", card.description));
        if (card.examples) back.append(element("span", "tutorial-card-examples", card.examples));
        if (card.note) back.append(element("span", "tutorial-card-note", card.note));
        inner.append(front, back);
        button.append(inner);
        button.addEventListener("click", () => {
          if (opened.has(id) || page.flipIds.find(candidate => !opened.has(candidate)) !== id) return;
          opened.add(id);
          sync();
        });
        interactive.set(id, {button, front, back, hint});
      } else node.append(element("code", "", card.expression));
      diagram.append(node);
    }

    // Draw from the object's top edge TO the bottom edge of its type.
    // SVG geometry follows actual card sizes, including wrapped text and resize.
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.classList.add("tutorial-edges");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "箭头从对象指向它所属的类型");
    const markerId = `tutorial-arrow-${++diagramSequence}`;
    const defs = document.createElementNS(ns, "defs");
    const marker = document.createElementNS(ns, "marker");
    for (const [key, value] of Object.entries({id: markerId, markerWidth: "8", markerHeight: "8", refX: "7", refY: "4", orient: "auto", markerUnits: "userSpaceOnUse"})) marker.setAttribute(key, value);
    const arrow = document.createElementNS(ns, "path");
    arrow.setAttribute("d", "M 0 0 L 7 4 L 0 8");
    arrow.setAttribute("fill", "none");
    marker.append(arrow);
    defs.append(marker);
    svg.append(defs);
    const paths = tutorial.edges.filter(edge => nodes.has(edge.fromId) && nodes.has(edge.toId)).map(edge => {
      const path = document.createElementNS(ns, "path");
      path.dataset.from = edge.fromId;
      path.dataset.to = edge.toId;
      path.setAttribute("marker-end", `url(#${markerId})`);
      const title = document.createElementNS(ns, "title");
      title.textContent = `${tutorial.cards.find(card => card.id === edge.fromId)!.expression} → ${edge.toId === "universe" ? tutorial.universeLabel : tutorial.cards.find(card => card.id === edge.toId)!.expression}`;
      path.append(title);
      svg.append(path);
      return {edge, path};
    });
    diagram.prepend(svg);
    const draw = () => {
      if (!root.isConnected) { observer?.disconnect(); return; }
      const bounds = diagram.getBoundingClientRect();
      svg.setAttribute("viewBox", `0 0 ${bounds.width} ${bounds.height}`);
      for (const {edge, path} of paths) {
        const from = nodes.get(edge.fromId)!.getBoundingClientRect();
        const to = nodes.get(edge.toId)!.getBoundingClientRect();
        const x1 = from.left + from.width / 2 - bounds.left;
        const y1 = from.top - bounds.top;
        const x2 = to.left + to.width / 2 - bounds.left;
        const y2 = to.bottom - bounds.top - 4;
        const middle = (y1 + y2) / 2;
        path.setAttribute("d", `M ${x1} ${y1} V ${middle} H ${x2} V ${y2}`);
      }
    };
    observer = new ResizeObserver(draw);
    observer.observe(diagram);
    for (const node of nodes.values()) observer.observe(node);
    viewport.append(diagram);
    footer.append(status, next);
    next.addEventListener("click", () => {
      if (page.flipIds.some(id => !opened.has(id))) return;
      if (pageIndex < tutorial.pages.length - 1) {
        pageIndex++;
        render();
        window.scrollTo(0, 0);
        root.querySelector<HTMLElement>("h1")?.focus({preventScroll: true});
      } else onNavigate?.(tutorial.nextLevelId);
    });
    root.replaceChildren(heading, prose, viewport, footer);
    sync();
  };
  render();
  return root;
}
