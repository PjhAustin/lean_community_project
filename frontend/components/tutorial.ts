import { quizView } from "./tutorial-quiz.js";
import { icon } from "./graphics.js";
import type { Colors, Tutorial } from "../models.js";
import { categoryColor, moduleColor } from "../color-resolver.js";
import { element } from "./dom.js";
import { markdownView } from "./markdown.js";
import { transitionView } from "./view-transition.js";

let diagramSequence = 0;
const ARROW_TIP_GAP = 8;

/** A configured reading sequence, independent of Lean proof/completion state. */
export function tutorialView(tutorial: Tutorial, colors: Colors, onComplete?: () => void, signal?: AbortSignal): HTMLElement {
  const root = element("article", "tutorial");
  const opened = new Set<string>();
  let pageIndex = 0;
  let observer: ResizeObserver | undefined;

  signal?.addEventListener("abort", () => observer?.disconnect(), {once: true});
  const questions = tutorial.questions ?? [];
  let quiz: HTMLElement | undefined;
  let reviewTrigger: HTMLButtonElement | undefined;
  const showQuiz = () => {
    observer?.disconnect();
    quiz ??= quizView(questions, ({reviewCardId: cardId, reviewParagraph}, trigger) => {
      reviewTrigger = trigger;
      pageIndex = tutorial.pages.findIndex(page => page.flipIds.includes(cardId));
      render(cardId, reviewParagraph);
    }, onComplete, signal);
    root.dataset.page = "quiz";
    root.replaceChildren(quiz);
    if (reviewTrigger) {
      reviewTrigger.focus({preventScroll: true});
      reviewTrigger.closest(".quiz-card")?.scrollIntoView({block: "center"});
      return;
    }
    window.scrollTo(0, 0);
    quiz.querySelector<HTMLElement>("h1")?.focus({preventScroll: true});
  };
  const render = (reviewId?: string, reviewParagraph?: number | null) => {
    observer?.disconnect();
    const page = tutorial.pages[pageIndex]!;
    root.dataset.page = String(pageIndex + 1);
    const heading = element("h1", "tutorial-title");
    heading.append(element("span", "page-number", `（${pageIndex + 1}/${tutorial.pages.length}）`), page.title);
    heading.tabIndex = -1;
    const prose = markdownView(page.paragraphs.join("\n\n"));
    prose.classList.add("tutorial-prose");
    const viewport = element("div", "tutorial-diagram-viewport");
    viewport.tabIndex = 0;
    const diagramLabel = tutorial.diagramLabel ?? "类型关系图，箭头指向对象所属的类型";
    viewport.setAttribute("aria-label", diagramLabel);
    const diagram = element("div", "tutorial-diagram");
    const columns = page.columns ?? tutorial.columns ?? 4;
    diagram.dataset.columns = String(columns);
    diagram.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
    const nodes = new Map<string, HTMLElement>();
    if (tutorial.universeLabel) {
      const universe = element("div", "tutorial-universe", tutorial.universeLabel);
      universe.style.gridArea = "1 / 2 / 2 / span 2";
      diagram.append(universe);
      nodes.set("universe", universe);
    }
    if (page.leadIn) {
      const leadIn = markdownView(page.leadIn.paragraphs.join("\n\n"));
      leadIn.classList.add("tutorial-diagram-lead-in");
      const column = page.leadIn.column ?? 1;
      const span = page.leadIn.columnSpan ?? columns - column + 1;
      leadIn.style.gridArea = `${page.leadIn.row} / ${column} / ${page.leadIn.row + 1} / span ${span}`;
      diagram.append(leadIn);
    }
    const conclusion = page.afterFlipText ? markdownView(page.afterFlipText) : null;
    if (conclusion) {
      conclusion.classList.add("tutorial-conclusion");
      conclusion.style.visibility = "hidden";
      conclusion.setAttribute("role", "status");
    }
    const conversion = page.conversion ? element("section", "tutorial-conversion") : null;
    if (conversion && page.conversion) {
      conversion.setAttribute("aria-label", `${page.conversion.label} 的证明转换`);
      conversion.style.setProperty("--proof-color", categoryColor("proof", colors));
      conversion.append(element("span", "conversion-port", page.conversion.inputLabel),
        element("span", "conversion-arrow", "→"), element("code", "conversion-module", page.conversion.label),
        element("span", "conversion-arrow", "→"), element("span", "conversion-port", page.conversion.outputLabel));
    }
    const interactive = new Map<string, {button: HTMLButtonElement; front: HTMLElement; back: HTMLElement; hint: HTMLElement}>();
    const footer = element("footer", "tutorial-footer");
    const status = element("p", "tutorial-status");
    status.setAttribute("role", "status");
    const next = element("button", "check-button tutorial-next", page.buttonLabel);
    next.append(icon("forward"));
    next.type = "button";
    const frontLabel = (id: string) => {
      const card = tutorial.cards.find(card => card.id === id)!;
      return card.flipLabel ?? card.expression;
    };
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
        item.button.setAttribute("aria-label", revealed ? `${card.expression}，已翻开` : `翻开 ${card.flipLabel ?? `${card.expression} 卡片`}`);
        item.front.setAttribute("aria-hidden", String(revealed));
        item.back.setAttribute("aria-hidden", String(!revealed));
        item.hint.replaceChildren(icon(locked ? "lock" : "reset"), locked ? "锁定" : "点击翻开");
        item.button.title = locked && pendingId ? `请先翻开 ${frontLabel(pendingId)}` : "";
      }
      next.disabled = pendingId !== undefined || (pageIndex === tutorial.pages.length - 1 && !onComplete);
      if (conclusion && pendingId === undefined) {
        // Wait for the actual flips, including a rapid pair of clicks or reduced motion.
        const flips = viewport.getAnimations({subtree: true}).map(animation => animation.finished);
        void Promise.allSettled(flips).then(() => { conclusion.style.visibility = "visible"; });
      }
      if (conversion && page.conversion) conversion.hidden = !opened.has(page.conversion.afterId);
      status.hidden = page.flipIds.length === 0;
      status.textContent = pendingId ? `请翻开 ${frontLabel(pendingId)}` : "全部卡片已翻开";
    };
    for (const id of page.visibleIds) {
      const card = tutorial.cards.find(card => card.id === id)!;
      const isInteractive = page.flipIds.includes(id);
      const node = isInteractive ? element("button", "tutorial-card") : element("div", "tutorial-card tutorial-card-static");
      node.dataset.cardId = id;
      node.dataset.category = card.category;
      if (tutorial.edges.some(edge => edge.labelCardId === id)) node.dataset.overEdge = "true";
      const position = page.cardPositions?.[id] ?? card;
      node.style.gridArea = `${position.row} / ${position.column} / ${position.row + 1} / span 2`;
      const offsetTop = page.cardPositions?.[id]?.offsetTop;
      if (offsetTop) node.style.marginTop = `${offsetTop}px`;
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
        back.append(element("span", "tutorial-card-name", card.expression));
        if (card.category === "operation") back.append(markdownView(card.description));
        else back.append(element("span", "tutorial-card-description", card.description));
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
    svg.setAttribute("aria-label", diagramLabel);
    const markerId = `tutorial-arrow-${++diagramSequence}`;
    const defs = document.createElementNS(ns, "defs");
    const marker = document.createElementNS(ns, "marker");
    for (const [key, value] of Object.entries({id: markerId, markerWidth: "8", markerHeight: "8", refX: "7", refY: "4", orient: "auto", markerUnits: "userSpaceOnUse"})) marker.setAttribute(key, value);
    const arrow = document.createElementNS(ns, "path");
    arrow.setAttribute("d", "M 0 0 L 7 4 L 0 8");
    arrow.setAttribute("fill", "none");
    marker.setAttribute("overflow", "visible");
    marker.append(arrow);
    defs.append(marker);
    svg.append(defs);
    const edgeLabel = (id: string) => {
      if (id === "universe") return tutorial.universeLabel;
      if (interactive.has(id) && !opened.has(id)) return frontLabel(id);
      return tutorial.cards.find(card => card.id === id)!.expression;
    };
    const paths = tutorial.edges.filter(edge => nodes.has(edge.fromId) && nodes.has(edge.toId) && (!edge.labelCardId || nodes.has(edge.labelCardId))).map(edge => {
      const path = document.createElementNS(ns, "path");
      path.dataset.from = edge.fromId;
      path.dataset.to = edge.toId;
      path.dataset.relation = edge.relation ?? "type";
      path.setAttribute("marker-end", `url(#${markerId})`);
      const title = document.createElementNS(ns, "title");
      const relation = {type: "类型归属", implication: "蕴含", application: "证明应用"}[edge.relation ?? "type"];
      title.textContent = `${relation}：${edgeLabel(edge.fromId)} → ${edgeLabel(edge.toId)}`;
      path.append(title);
      svg.append(path);
      return {edge, path};
    });
    diagram.prepend(svg);
    // On first paint, bring the first actionable card into the diagram viewport.
    // Later flips leave the explanation in place until the reader scrolls.
    let initialPosition = true;
    const draw = () => {
      if (!root.isConnected || signal?.aborted) { observer?.disconnect(); return; }
      if (initialPosition && viewport.clientWidth) {
        initialPosition = false;
        const first = nodes.get(reviewId ?? page.flipIds[0] ?? "");
        const center = first ? first.offsetLeft + first.offsetWidth / 2 : diagram.offsetWidth / 2;
        viewport.scrollLeft = center + diagram.offsetLeft - viewport.clientWidth / 2;
      }
      const bounds = diagram.getBoundingClientRect();
      svg.setAttribute("viewBox", `0 0 ${bounds.width} ${bounds.height}`);
      for (const {edge, path} of paths) {
        const from = nodes.get(edge.fromId)!.getBoundingClientRect();
        const to = nodes.get(edge.toId)!.getBoundingClientRect();
        const x1 = from.left + from.width / 2 - bounds.left;
        const y1 = from.top - bounds.top - 3;
        const x2 = to.left + to.width / 2 - bounds.left;
        // An upward arrow must stop BELOW the target, outside its border/shadow.
        const y2 = to.bottom - bounds.top + ARROW_TIP_GAP;
        const middle = (y1 + y2) / 2;
        if (edge.relation === "implication" || edge.relation === "application") {
          const startX = from.right - bounds.left + 3;
          const endX = to.left - bounds.left - ARROW_TIP_GAP;
          const centerY = from.top + from.height / 2 - bounds.top;
          // Leave the vertical proof link and its arrowhead clear at the crossing.
          const label = edge.labelCardId && nodes.get(edge.labelCardId);
          const cross = label && label.getBoundingClientRect();
          const mid = cross ? cross.left + cross.width / 2 - bounds.left : null;
          const gap = mid !== null && mid > startX + 8 && mid < endX - 8
            ? `H ${mid-6} M ${mid+6} ${centerY}` : "";
          path.setAttribute("d", `M ${startX} ${centerY} ${gap} H ${endX}`);
        } else if (columns === 6 && Math.abs(x1 - x2) > 1) {
          const targetY = to.top + to.height / 2 - bounds.top;
          const targetX = (x1 < x2 ? to.left - ARROW_TIP_GAP : to.right + ARROW_TIP_GAP) - bounds.left;
          path.setAttribute("d", `M ${x1} ${y1} V ${targetY} H ${targetX}`);
        } else path.setAttribute("d", `M ${x1} ${y1} V ${middle} H ${x2} V ${y2}`);
      }
    };
    // On narrow screens, start at the first required card without scrolling the page.
    const first = reviewId ?? page.flipIds[0];
    const initialCard = first && nodes.get(first);
    if (initialCard) requestAnimationFrame(() => {
      if (!viewport.isConnected || viewport.scrollWidth <= viewport.clientWidth) return;
      const box = initialCard.getBoundingClientRect();
      viewport.scrollLeft += box.left - viewport.getBoundingClientRect().left + (box.width - viewport.clientWidth) / 2;
    });
    observer = new ResizeObserver(draw);
    observer.observe(diagram);
    for (const node of nodes.values()) observer.observe(node);
    viewport.append(diagram);
    footer.append(status, next);
    next.addEventListener("click", () => {
      if (page.flipIds.some(id => !opened.has(id))) return;
      if (pageIndex < tutorial.pages.length - 1) {
        void transitionView(() => {
          pageIndex++;
          render();
          window.scrollTo(0, 0);
          root.querySelector<HTMLElement>("h1")?.focus({preventScroll: true});
        }, "left", root);
      } else if (questions.length) {
        void transitionView(showQuiz, "left", root);
      } else { observer?.disconnect(); onComplete?.(); }
    });
    const sectionTitle = tutorial.title ? element("p", "tutorial-section-title", tutorial.title) : null;
    root.replaceChildren(...(sectionTitle ? [sectionTitle] : []), heading, prose, viewport,
      ...(conclusion ? [conclusion] : []), ...(conversion ? [conversion] : []), footer);
    sync();
    if (reviewId && initialCard) {
      const bar = element("div", "tutorial-review-bar");
      const back = element("button", "check-button", "返回答题");
      back.prepend(icon("back"));
      back.addEventListener("click", showQuiz);
      bar.append(back);
      footer.remove();
      root.prepend(bar);
      const paragraph = reviewParagraph ? prose.querySelectorAll("p")[reviewParagraph - 1] : null;
      if (paragraph) {
        const mark = element("mark");
        mark.append(...Array.from(paragraph.childNodes));
        paragraph.append(mark);
        paragraph.tabIndex = -1;
      }
      const target = paragraph ?? initialCard;
      target.classList.add("review-target");
      target.focus({preventScroll: true});
      target.scrollIntoView({block: "center", inline: "center"});
    }
    // Draw links and align the first card before the next-page snapshot is taken.
    queueMicrotask(draw);
  };
  render();
  return root;
}
