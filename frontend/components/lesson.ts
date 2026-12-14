import type { Level, Colors } from "../models.js";
import { element } from "./dom.js";
import { markdownView } from "./markdown.js";
import { treeExerciseView, codeExerciseView } from "./proof-exercises.js";
import { codeWorkspace } from "./code-workspace.js";
import { tutorialView } from "./tutorial.js";

export function lessonView(level: Level, markdown: string | null, colors: Colors, onNavigate?: (id: string) => void): HTMLElement {
  const main = element("main", "lesson");
  main.dataset.kind = level.kind;
  if (level.kind === "tutorial") {
    main.append(tutorialView(level, colors, onNavigate));
  } else if (level.kind === "markdown") {
    if (markdown === null) throw new Error("Missing Markdown lesson content");
    const article = element("article", "markdown-lesson");
    article.setAttribute("aria-label", level.title);
    article.append(markdownView(markdown));
    main.append(article);
  } else {
    main.append(element("h1", "exercise-title", level.title));
    if (level.kind === "code" && level.code?.referenceLevelId) {
      main.classList.add("code-lesson");
      main.append(codeWorkspace(level, colors, onNavigate));
    } else main.append(level.kind === "tree" ? treeExerciseView(level, colors, onNavigate) : codeExerciseView(level));
  }
  return main;
}
