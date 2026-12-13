import type { Atlas, Colors, Level } from "../models.js";
import { typeColor } from "../color-resolver.js";
import { element } from "./dom.js";
import { methodBook } from "./method-book.js";

/** Wrap any level's existing DOM so browsing/collapsing preserves check state. */
export function withAtlas(lesson: HTMLElement, atlas: Atlas, colors: Colors, level: Level): HTMLElement {
  const shell = element("div", "atlas-shell");
  shell.dataset.collapsed = "false";
  const sidebar = element("aside", "atlas-sidebar");
  sidebar.setAttribute("aria-label", "图鉴册与方法册");
  const content = element("div", "atlas-content");
  content.id = "atlas-content";
  const heading = element("h2", "atlas-heading", "图鉴册");
  const pages = element("div", "atlas-pages");
  const methods = methodBook(level.tree?.methods ?? level.code?.allowedMethods ?? [], colors, level.kind === "tree", level.kind === "code");
  let book = level.kind === "tree" || level.code?.referenceLevelId ? "方法册" : "图鉴册";
  const tabs = element("div", "book-tabs");
  const tabButtons: HTMLButtonElement[] = [];
  const updateBook = () => {
    heading.textContent = book;
    pages.hidden = book !== "图鉴册";
    methods.hidden = book !== "方法册";
    tabButtons.forEach(button => button.setAttribute("aria-pressed", String(button.textContent === book)));
    const label = `${content.hidden ? "展开" : "收起"}${book}`;
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  };
  for (const name of ["图鉴册", "方法册"]) {
    const button = element("button", "book-tab", name);
    button.type = "button";
    button.addEventListener("click", () => { book = name; updateBook(); });
    tabButtons.push(button);
    tabs.append(button);
  }
  const toggle = element("button", "atlas-toggle", "‹");
  toggle.type = "button";
  toggle.setAttribute("aria-label", "收起图鉴册");
  toggle.setAttribute("aria-expanded", "true");
  toggle.setAttribute("aria-controls", content.id);
  toggle.title = "收起图鉴册";
  toggle.addEventListener("click", () => {
    const collapsed = shell.dataset.collapsed !== "true";
    shell.dataset.collapsed = String(collapsed);
    content.hidden = collapsed;
    toggle.textContent = collapsed ? "›" : "‹";
    toggle.setAttribute("aria-expanded", String(!collapsed));
    updateBook();
  });
  const showGroups = () => {
    pages.replaceChildren();
    for (const group of atlas.groups) {
      const button = element("button", "atlas-group", group.label);
      button.style.backgroundColor = typeColor(group.visualTypeKey, colors);
      button.type = "button";
      button.addEventListener("click", () => {
        const back = element("button", "text-button atlas-back", "返回一级");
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
  sidebar.append(content, toggle);
  shell.append(sidebar, lesson);
  updateBook();
  return shell;
}
