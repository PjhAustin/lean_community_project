import { icon } from "./graphics.js";
import type { Atlas, Colors, Level } from "../models.js";
import { typeColor } from "../color-resolver.js";
import { element } from "./dom.js";
import { methodBook } from "./method-book.js";

/** Wrap any level's existing DOM so browsing/collapsing preserves check state. */
export function withAtlas(lesson: HTMLElement, atlas: Atlas, colors: Colors, level: Level): HTMLElement {
  const shell = element("div", "atlas-shell");
  const methods = methodBook(level.tree?.methods ?? level.code?.allowedMethods ?? [], colors,
    level.kind === "tree" && !level.introduction, level.kind === "code");
  shell.append(bookSidebar(shell, atlas, colors, methods, level.kind === "tree" || !!level.code?.referenceLevelId || !!level.code?.goal), lesson);
  return shell;
}

export function bookSidebar(shell: HTMLElement, atlas: Atlas | undefined, colors: Colors, methods: HTMLElement, preferMethods: boolean) {
  shell.dataset.collapsed = "false";
  const sidebar = element("aside", "atlas-sidebar");
  sidebar.setAttribute("aria-label", "图鉴册与方法册");
  const content = element("div", "atlas-content");
  content.id = "atlas-content";
  const heading = element("h2", "atlas-heading", "图鉴册");
  const pages = element("div", "atlas-pages");
  let book = preferMethods ? "方法册" : "图鉴册";
  const tabs = element("div", "book-tabs");
  const tabButtons: HTMLButtonElement[] = [];
  const updateBook = () => {
    heading.textContent = book;
    pages.hidden = book !== "图鉴册";
    methods.hidden = book !== "方法册";
    tabButtons.forEach(button => button.setAttribute("aria-pressed", String(button.textContent === book)));
    const label = `${shell.dataset.collapsed === "true" ? "展开" : "收起"}${book}`;
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  };
  for (const name of ["图鉴册", "方法册"]) {
    const button = element("button", "book-tab", name);
    button.prepend(icon(name === "方法册" ? "tree" : "layers"));
    button.type = "button";
    button.addEventListener("click", () => { book = name; updateBook(); });
    tabButtons.push(button);
    tabs.append(button);
  }
  const toggle = element("button", "atlas-toggle");
  toggle.append(icon("more"));
  toggle.type = "button";
  toggle.setAttribute("aria-label", "收起图鉴册");
  toggle.setAttribute("aria-expanded", "true");
  toggle.setAttribute("aria-controls", content.id);
  toggle.title = "收起图鉴册";
  toggle.addEventListener("click", () => {
    const collapsed = shell.dataset.collapsed !== "true";
    shell.dataset.collapsed = String(collapsed);
    if (collapsed && content.contains(document.activeElement)) toggle.focus({preventScroll: true});
    content.inert = collapsed;
    content.setAttribute("aria-hidden", String(collapsed));
    toggle.setAttribute("aria-expanded", String(!collapsed));
    updateBook();
  });
  const showGroups = () => {
    pages.replaceChildren();
    if (!atlas) { pages.append(element("p", "empty-hint", "图鉴暂不可用。")); return; }
    for (const group of atlas.groups) {
      const button = element("button", "atlas-group", group.label);
      button.append(icon("more"));
      button.style.backgroundColor = typeColor(group.visualTypeKey, colors);
      button.type = "button";
      button.addEventListener("click", () => {
        const back = element("button", "text-button atlas-back", "返回一级");
        back.prepend(icon("back"));
        back.type = "button";
        back.addEventListener("click", () => { showGroups(); pages.querySelector("button")?.focus(); });
        const title = element("h3", "atlas-group-title", group.label);
        title.tabIndex = -1;
        const list = element("ul", "atlas-entries");
        for (const entry of group.entries) {
          const item = element("li", "atlas-entry");
          item.style.backgroundColor = typeColor(entry.visualTypeKey, colors);
          item.append(element("code", "", entry.label));
          list.append(item);
        }
        pages.replaceChildren(back, title, list);
        title.focus();
      });
      pages.append(button);
    }
  };
  showGroups();
  content.append(tabs, heading, pages, methods);
  // Clip the book while its column opens or closes, without squeezing/reflowing its text.
  const viewport = element("div", "atlas-book-viewport");
  viewport.append(content);
  sidebar.append(viewport, toggle);
  updateBook();
  return sidebar;
}
