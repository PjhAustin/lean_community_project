import { brandMark, icon } from "./components/graphics.js";
import { getAtlas, getCatalog, getColors, getLevel, getLessonContent } from "./api.js";
import { applyInterfaceColors } from "./color-resolver.js";
import { element } from "./components/dom.js";
import { chapterSelector, chapterTree } from "./components/navigation.js";
import { lessonView } from "./components/lesson.js";
import { withAtlas } from "./components/atlas.js";
import type { Chapter } from "./navigation-model.js";
import { errorText } from "./presentation.js";
import { provenLevelIds } from "./proof-memory.js";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("Missing application root");

interface HeaderMeta {
  backLabel?: string;
  onBack?: () => void;
  position?: string;
  onReset?: () => void;
}

async function start(root: HTMLElement): Promise<void> {
  try {
    const [catalog, colors] = await Promise.all([getCatalog(), getColors()]);
    applyInterfaceColors(colors);
    let viewVersion = 0;
    let activeLesson: AbortController | undefined;

    const show = (content: HTMLElement, meta: HeaderMeta) => {
      activeLesson?.abort();
      activeLesson = undefined;
      const header = element("header", "site-header");
      const left = element("div", "header-left");
      const brand = element("div", "brand", "Lean Logic");
      brand.prepend(brandMark());
      left.append(brand);

      const right = element("div", "header-right");
      if (meta.onReset) {
        const resetBtn = element("button", "text-button header-reset-link", "重置");
        resetBtn.prepend(icon("reset"));
        resetBtn.type = "button";
        resetBtn.addEventListener("click", meta.onReset);
        right.append(resetBtn);
      }
      if (meta.onBack && meta.backLabel) {
        const backBtn = element("button", "text-button", meta.backLabel);
        backBtn.prepend(icon("back"));
        backBtn.type = "button";
        backBtn.addEventListener("click", meta.onBack);
        right.append(backBtn);
      } else if (meta.position) {
        right.append(element("span", "lesson-label", meta.position));
      }

      header.append(left, right);
      root.replaceChildren(header, content);
      document.title = "Lean Logic";
      window.scrollTo(0, 0);
    };

    const chapters = () => {
      viewVersion++;
      show(chapterSelector(catalog, tree), { position: "章节选择" });
    };

    const tree = (chapter: Chapter) => {
      viewVersion++;
      const accessible = {
        ...catalog,
        completedLevelIds: [...new Set([...catalog.completedLevelIds, ...provenLevelIds()])],
      };
      show(chapterTree(chapter, accessible, id => void lesson(id, chapter)), {
        backLabel: "返回章节",
        onBack: chapters,
      });
    };

    const lesson = async (id: string, chapter: Chapter) => {
      const version = ++viewVersion;
      show(element("main", "loading", "正在加载关卡…"), {
        backLabel: "返回关卡树",
        onBack: () => tree(chapter),
      });

      try {
        const [level, atlas] = await Promise.all([getLevel(id), getAtlas()]);
        const markdown = level.kind === "markdown" ? await getLessonContent(id) : null;
        if (version !== viewVersion) return;

        let resetHandler: (() => void) | null = null;
        const isLiveTree = level.kind === "tree" && level.tree?.engine === "lean";
        const lifecycle = new AbortController();
        const lessonEl = lessonView(level, markdown, colors, nextId => void lesson(nextId, chapter), {
          atlas,
          signal: lifecycle.signal,
          onNavigate: nextId => void lesson(nextId, chapter),
          onRegisterReset: fn => {
            resetHandler = fn;
            if (lifecycle === activeLesson) root.querySelector<HTMLButtonElement>(".header-reset-link")?.removeAttribute("hidden");
          },
        });

        const wrapped = isLiveTree ? lessonEl : withAtlas(lessonEl, atlas, colors, level);
        show(wrapped, {
          backLabel: "返回关卡树",
          onBack: () => tree(chapter),
          onReset: isLiveTree ? () => resetHandler?.() : undefined,
        });
        activeLesson = lifecycle;
        if (!resetHandler) root.querySelector<HTMLButtonElement>(".header-reset-link")?.setAttribute("hidden", "");
        document.title = `Lean Logic · ${level.title}`;
      } catch (error) {
        if (version !== viewVersion) return;
        show(element("main", "load-error", errorText(error)), {
          backLabel: "返回关卡树",
          onBack: () => tree(chapter),
        });
      }
    };

    chapters();
  } catch (error) {
    const failure = element("main", "load-error");
    failure.setAttribute("role", "alert");
    const retry = element("button", "check-button", "重新加载");
    retry.addEventListener("click", () => location.reload());
    failure.append(element("h1", "", "暂时无法加载章节"), element("p", "", errorText(error)), retry);
    root.replaceChildren(failure);
  } finally {
    root.setAttribute("aria-busy", "false");
  }
}

void start(root);
