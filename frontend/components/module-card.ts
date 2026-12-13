import { checkModule } from "../api.js";
import { moduleColor } from "../color-resolver.js";
import type { Colors, GameModule, Level } from "../models.js";
import { errorText, resultText } from "../presentation.js";
import { element } from "./dom.js";

const labels = { type: "类型", term: "项", proposition: "命题", proof: "证明", operation: "操作" };

export function moduleCard(module: GameModule, level: Level, colors: Colors): HTMLElement {
  const card = element("article", "module-card");
  card.dataset.moduleId = module.id;
  card.style.backgroundColor = moduleColor(module, level.modules, colors);
  card.setAttribute("aria-labelledby", `module-${module.id}`);
  const label = element("span", "module-category", labels[module.category]);
  const title = element("h3", "module-expression");
  title.id = `module-${module.id}`;
  title.append(element("code", "", module.expression));
  card.append(label, title, element("p", "module-description", module.description));

  // Proofs are display-only at this stage; no proof operations are introduced.
  if (module.checkable && module.category !== "proof" && module.category !== "operation") {
    const action = element("div", "module-action");
    const button = element("button", "check-button", "检查");
    button.type = "button";
    button.setAttribute("aria-label", `检查 ${module.expression}`);
    const command = element("code", "check-command", `#check ${module.checkTarget}`);
    const feedback = element("p", "check-feedback", "尚未检查");
    feedback.id = `result-${module.id}`;
    feedback.setAttribute("role", "status");
    feedback.setAttribute("aria-live", "polite");
    feedback.setAttribute("aria-atomic", "true");
    button.setAttribute("aria-describedby", feedback.id);
    button.addEventListener("click", async () => {
      button.disabled = true;
      button.textContent = "检查中…";
      card.setAttribute("aria-busy", "true");
      feedback.textContent = "正在等待 Lean 返回结果…";
      feedback.dataset.state = "pending";
      try {
        const result = await checkModule(level.id, module.id);
        feedback.textContent = resultText(module, result);
        feedback.dataset.state = result.ok ? "success" : "error";
      } catch (error) {
        feedback.textContent = errorText(error);
        feedback.dataset.state = "error";
      } finally {
        card.setAttribute("aria-busy", "false");
        button.disabled = false;
        button.textContent = "再次检查";
      }
    });
    action.append(button, command);
    card.append(action, feedback);
  }
  return card;
}
