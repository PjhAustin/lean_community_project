import { sharedBackground } from "./components/shared-background.js";
import { brandMark, icon } from "./components/graphics.js";
import { getAtlas, getCatalog, getColors, getLevel, getLessonContent } from "./api.js";
import { applyInterfaceColors } from "./color-resolver.js";
import { element } from "./components/dom.js";
import { chapterSelector, chapterTree } from "./components/navigation.js";
import { lessonView } from "./components/lesson.js";
import { withAtlas } from "./components/atlas.js";
import type { Chapter } from "./navigation-model.js";
import { errorText } from "./presentation.js";
import { forgetProof, pendingPractice, provenLevelIds, rememberProof } from "./proof-memory.js";
import { transitionView, type ViewMotion } from "./components/view-transition.js";

const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("Missing application root");

interface HeaderMeta {
  backLabel?: string;
  onBack?: () => void;
  onReset?: () => void;
}

async function start(root: HTMLElement): Promise<void> {
  const background = sharedBackground(root);
  try {
    const [catalog, colors] = await Promise.all([getCatalog(), getColors()]);
    applyInterfaceColors(colors);
    let viewVersion = 0;
    let selectedChapterId = catalog.chapters[0]?.id;
    let activeLesson: AbortController | undefined;
    const completedLessons = new Set<string>();

    const show = (createContent: () => HTMLElement, meta: HeaderMeta, onShown?: () => void, motion: ViewMotion = "fade") => {
      activeLesson?.abort();
      activeLesson = undefined;
      return transitionView(() => {
        const content = createContent();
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
          const backBtn = element("button", meta.backLabel === "返回章节" ? "text-button header-chapter-back" : "text-button", meta.backLabel);
          backBtn.prepend(icon("back"));
          backBtn.type = "button";
          backBtn.addEventListener("click", meta.onBack);
          right.append(backBtn);
        }

        header.append(left, right);
        const isNavigation = content.matches(".chapter-page, .chapter-tree");
        let homeScreen: HTMLElement | null = null;
        if (isNavigation) {
          const screen = element("div", "navigation-screen");
          screen.append(content);
          root.replaceChildren(header, screen);
          if (content.matches(".chapter-page")) homeScreen = screen;
        } else root.replaceChildren(header, content);
        background.mount(homeScreen);
        document.title = "Lean Logic";
        window.scrollTo(0, 0);
        onShown?.();
      }, motion);
    };

    const chapters = (motion: ViewMotion = "fade") => {
      viewVersion++;
      return show(() => chapterSelector(catalog, chapter => tree(chapter, "down"), selectedChapterId), {}, undefined, motion);
    };

    const tree = (chapter: Chapter, motion: ViewMotion = "fade") => {
      viewVersion++;
      selectedChapterId = chapter.id;
      const accessible = {
        ...catalog,
        completedLevelIds: [...new Set([...catalog.completedLevelIds, ...completedLessons, ...provenLevelIds()])],
      };
      return show(() => chapterTree(chapter, accessible, id => void lesson(id, chapter)), {
        backLabel: "返回章节",
        onBack: () => chapters("up"),
      }, undefined, motion);
    };

    const lesson = async (id: string, chapter: Chapter) => {
      const version = ++viewVersion;
      show(() => element("main", "loading", "正在加载关卡…"), {
        backLabel: "返回关卡树",
        onBack: () => tree(chapter),
      });

      try {
        const [level, atlas] = await Promise.all([getLevel(pendingPractice(id) ?? id), getAtlas()]);
        const markdown = level.kind === "markdown" ? await getLessonContent(id) : null;
        if (version !== viewVersion) return;

        let resetHandler: (() => void) | null = null;
        const isLiveTree = level.kind === "tree" && level.tree?.engine === "lean";
        const isCode = level.code?.engine === "lean";
        if (isCode) resetHandler = () => {
          forgetProof(level.id);
          void lesson(level.id, chapter);
        };
        const lifecycle = new AbortController();
        await show(() => {
          const lessonEl = lessonView(level, markdown, colors, nextId => void lesson(nextId, chapter), {
            atlas,
            signal: lifecycle.signal,
            onNavigate: nextId => void lesson(nextId, chapter),
            onFinishCode: () => rememberProof(level.id, [], level.code?.practiceLevelId),
            onFinishTutorial: nextId => {
              completedLessons.add(id);
              if (nextId) void lesson(nextId, chapter);
              else void tree(chapter);
            },
            onRegisterReset: fn => {
              resetHandler = fn;
              if (lifecycle === activeLesson) root.querySelector<HTMLButtonElement>(".header-reset-link")?.removeAttribute("hidden");
            },
          });

          return isLiveTree ? lessonEl : withAtlas(lessonEl, atlas, colors, level);
        }, {
          backLabel: "返回关卡树",
          onBack: () => tree(chapter),
          onReset: isLiveTree || isCode ? () => resetHandler?.() : undefined,
        }, () => {
          activeLesson = lifecycle;
          if (!resetHandler) root.querySelector<HTMLButtonElement>(".header-reset-link")?.setAttribute("hidden", "");
          document.title = `Lean Logic · ${level.title}`;
        });
      } catch (error) {
        if (version !== viewVersion) return;
        show(() => element("main", "load-error", errorText(error)), {
          backLabel: "返回关卡树",
          onBack: () => tree(chapter),
        });
      }
    };

    await chapters();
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
