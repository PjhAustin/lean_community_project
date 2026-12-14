import type { Atlas, Level, Colors } from "../models.js";
import { element } from "./dom.js";
import { markdownView } from "./markdown.js";
import { treeExerciseView, codeExerciseView } from "./proof-exercises.js";
import { codeWorkspace } from "./code-workspace.js";
import { tutorialView } from "./tutorial.js";

export interface LessonViewOptions {
  atlas?: Atlas;
  onNavigate?: (id: string) => void;
  signal?: AbortSignal;
  onRegisterReset?: (fn: () => void) => void;
}

export function lessonView(
  level: Level,
  markdown: string | null,
  colors: Colors,
  onNavigate?: (id: string) => void,
  options?: LessonViewOptions,
): HTMLElement {
  const main = element("main", "lesson");
  main.dataset.kind = level.kind;
  const navigate = options?.onNavigate ?? onNavigate;

  if (level.kind === "tutorial") {
    main.append(tutorialView(level, colors, navigate));
  } else if (level.kind === "markdown") {
    if (markdown === null) throw new Error("Missing Markdown lesson content");
    const article = element("article", "markdown-lesson");
    article.setAttribute("aria-label", level.title);
    article.append(markdownView(markdown));
    main.append(article);
  } else if (level.kind === "tree" && level.tree?.engine === "lean") {
    main.classList.add("tree-lesson-v2");
    main.append(treeExerciseView(level, colors, navigate, {
      atlas: options?.atlas,
      signal: options?.signal,
      onRegisterReset: options?.onRegisterReset,
    }));
  } else {
    main.append(element("h1", "exercise-title", level.title));
    if (level.kind === "code" && level.code?.referenceLevelId) {
      main.classList.add("code-lesson");
      main.append(codeWorkspace(level, colors, navigate));
    } else {
      main.append(level.kind === "tree" ? treeExerciseView(level, colors, navigate) : codeExerciseView(level));
    }
  }
  return main;
}
