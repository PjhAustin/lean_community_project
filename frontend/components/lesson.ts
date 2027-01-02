import { withAtlas } from "./atlas.js";
import type { Atlas, Level, Colors } from "../models.js";
import { element } from "./dom.js";
import { markdownView } from "./markdown.js";
import { treeExerciseView, codeExerciseView } from "./proof-exercises.js";
import { codeWorkspace } from "./code-workspace.js";
import { tutorialView } from "./tutorial.js";
import { transitionView } from "./view-transition.js";

export interface LessonViewOptions {
  atlas?: Atlas;
  onNavigate?: (id: string) => void;
  onFinishCode?: () => void;
  onFinishTutorial?: (nextId: string | null) => void;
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

  const renderExercise = () => {
    main.replaceChildren();
    main.dataset.phase = "exercise";
    if (level.kind === "tutorial") {
      if (!level.tutorial) throw new Error("Missing tutorial configuration");
      const nextId = level.tutorial.nextLevelId;
      const finish = options?.onFinishTutorial;
      const onComplete = finish ? () => finish(nextId) : navigate && nextId ? () => navigate(nextId) : undefined;
      main.append(tutorialView(level.tutorial, colors, onComplete, options?.signal));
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
      if (level.kind === "code" && (level.code?.referenceLevelId || level.code?.goal)) {
        main.classList.add("code-lesson");
        main.append(codeWorkspace(level, colors, navigate, options?.signal, options?.onFinishCode));
      } else {
        main.append(level.kind === "tree" ? treeExerciseView(level, colors, navigate) : codeExerciseView(level));
      }
    }
  };
  if (level.introduction) {
    main.dataset.phase = "introduction";
    const intro = tutorialView(level.introduction, colors, () => {
      void transitionView(() => {
        renderExercise();
        window.scrollTo(0, 0);
      });
    }, options?.signal);
    if (level.tree?.engine === "lean" && options?.atlas) {
      main.append(withAtlas(intro, options.atlas, colors, level));
    } else main.append(intro);
  } else renderExercise();
  return main;
}
