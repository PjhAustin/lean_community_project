import type { Colors, Level, TreeState } from "../models.js";
import { categoryColor, typeColor } from "../color-resolver.js";
import { element } from "./dom.js";

export function buildReadOnlyTree(level: Level, colors: Colors, state: TreeState): HTMLElement {
  const exercise = level.tree!;
  const methods = new Map(exercise.methods.map(m => [m.id, m]));
  const root = element("section", "tree-exercise live-tree read-only-tree");
  const context = element("pre", "proof-context", state.nodes[0]?.context ?? "");
  const board = element("div", "proof-board live-proof-board");
  board.setAttribute("aria-label", "从左到右的只读证明树，可横向滚动");
  board.tabIndex = 0;

  const build = (id: string): HTMLElement => {
    const node = state.nodes.find(item => item.id === id)!;
    const branch = element("div", "proof-branch");
    branch.dataset.goalId = id;

    const target = element("div", "proof-goal");
    target.dataset.targetId = id;
    target.style.backgroundColor = typeColor(exercise.goalVisualTypeKey!, colors);
    target.append(element("code", "goal-expression", node.expression));

    const accepted = state.steps.find(step => step.targetId === id);
    const children = state.nodes.filter(item => item.parentId === id);

    const line = element("div", "proof-link");
    line.title = "只读证明连接";
    line.setAttribute("aria-label", "证明连接");
    line.setAttribute("role", "group");
    if (!accepted) line.classList.add("proof-stub");

    branch.append(target, line);

    if (accepted) {
      const method = methods.get(accepted.methodId)!;
      const installed = element("div", "installed-method proof-method is-verified");
      installed.dataset.methodFor = id;
      installed.style.backgroundColor = categoryColor("operation", colors);

      const top = element("div", "installed-method-head");
      top.append(
        element("code", "installed-method-name", method.label),
        element("span", "read-only-arity", method.introduces ? "引入假设" : `${accepted.arguments.length} 个空位`),
      );
      installed.append(top);

      const slots = element("div", "method-slots");
      accepted.arguments.forEach((term, index) => {
        const slot = element("div", "method-slot is-filled", methods.get(term)?.label ?? term);
        slot.dataset.slotIndex = String(index);
        slot.style.backgroundColor = categoryColor("proof", colors);
        slot.setAttribute("aria-label", `${method.label} 的第 ${index + 1} 个空位`);
        slots.append(slot);
      });
      installed.append(slots);
      installed.append(element("p", "goal-state", `已应用 ${node.method}`));
      branch.append(installed);
    }

    if (children.length) {
      const list = element("div", "proof-children");
      if (children.length === 1) list.classList.add("single-child");
      children.forEach(child => list.append(build(child.id)));
      branch.append(list);
    }
    return branch;
  };

  board.append(build(exercise.rootGoal.id));
  const note = element("p", "exercise-feedback", "证明树仅供对照，请在编辑区填写代码。");
  root.append(element("p", "readonly-prompt", exercise.prompt), context, board, note);
  return root;
}
