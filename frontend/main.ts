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

async function start(root: HTMLElement): Promise<void> {
  try {
    const [catalog, colors] = await Promise.all([getCatalog(), getColors()]);
    applyInterfaceColors(colors);
    let viewVersion = 0;
    const show = (content: HTMLElement, label: string, back?: () => void) => {
      const header = element("header", "site-header");
      header.append(element("div", "brand", "Lean Logic"));
      if (back) {
        const button = element("button", "text-button", label);
        button.type = "button";
        button.addEventListener("click", back);
        header.append(button);
      } else header.append(element("span", "lesson-label", label));
      root.replaceChildren(header, content);
      document.title = "Lean Logic";
      window.scrollTo(0, 0);
    };
    const chapters = () => {
      viewVersion++;
      show(chapterSelector(catalog, tree), "章节选择");
    };
    const tree = (chapter: Chapter) => {
      viewVersion++;
      const accessible = {...catalog, completedLevelIds: [...new Set([...catalog.completedLevelIds, ...provenLevelIds()])]};
      show(chapterTree(chapter, accessible, id => void lesson(id, chapter)), "返回章节", chapters);
    };
    const lesson = async (id: string, chapter: Chapter) => {
      const version = ++viewVersion;
      show(element("main", "loading", "正在加载关卡…"), "返回关卡树", () => tree(chapter));
      try {
        const [level, atlas] = await Promise.all([getLevel(id), getAtlas()]);
        const markdown = level.kind === "markdown" ? await getLessonContent(id) : null;
        if (version !== viewVersion) return;
        show(withAtlas(lessonView(level, markdown, colors, nextId => void lesson(nextId, chapter)), atlas, colors, level), "返回关卡树", () => tree(chapter));
        document.title = `Lean Logic · ${level.title}`;
      } catch (error) {
        if (version !== viewVersion) return;
        show(element("main", "load-error", errorText(error)), "返回关卡树", () => tree(chapter));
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
