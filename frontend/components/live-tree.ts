import type { Level, ProofStep, TreeState, Colors } from "../models.js";
import { applyTreeStep, getTreeState } from "../api.js";
import { errorText } from "../presentation.js";
import { element } from "./dom.js";
import { categoryColor, typeColor } from "../color-resolver.js";
import { aritySelect, BLOCK_MIME, readBlock } from "./method-book.js";
import { rememberProof, forgetProof } from "../proof-memory.js";

interface Draft { methodId: string; slots: (string | null)[] }

export function liveTreeView(level: Level, colors: Colors, options?: {referenceState?: TreeState; onNavigate?: (id: string) => void}): HTMLElement {
  const readOnly = !!options?.referenceState;
  const exercise = level.tree!;
  const root = element("section", "tree-exercise live-tree");
  if (readOnly) root.classList.add("read-only-tree");
  const board = element("div", "proof-board live-proof-board");
  board.setAttribute("aria-label", "从左到右的证明树");
  const context = element("pre", "proof-context");
  const message = element("p", "exercise-feedback", "正在读取 Lean 证明目标…");
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");
  let history: TreeState[] = [];
  const drafts = new Map<string, Draft>();
  let busy = false;
  const methods = new Map(exercise.methods.map(method => [method.id, method]));
  const current = () => history[history.length - 1]!;
  const next = element("button", "check-button next-code-level", "进入第 2.1 关");
  next.type = "button";
  next.hidden = true;
  next.addEventListener("click", () => {
    if (current().complete && exercise.nextLevelId) options?.onNavigate?.(exercise.nextLevelId);
  });

  function editable(id: string, draft: Draft): Draft {
    forgetProof(level.id);
    const index = current().steps.findIndex(step => step.targetId === id);
    if (index >= 0) {
      history = history.slice(0, index + 1);
      drafts.clear();
    }
    drafts.set(id, draft);
    return draft;
  }

  async function submit(id: string, draft: Draft): Promise<void> {
    if (busy || draft.slots.some(slot => slot === null)) return;
    const step: ProofStep = {targetId: id, methodId: draft.methodId, arguments: draft.slots as string[]};
    busy = true;
    message.textContent = "Lean 正在验证…";
    render();
    try {
      const state = await applyTreeStep(level.id, current().steps, step);
      if (state.ok) {
        history.push(state);
        drafts.delete(id);
        if (state.complete) rememberProof(level.id, state.steps);
        message.textContent = state.complete ? "Lean 证明检查通过，所有目标已解决。" : "Lean 已应用方法，请继续处理右侧目标。";
      } else {
        message.textContent = "Lean 检查未通过：\n" + state.diagnostics.map(item => item.data).join("\n");
      }
    } catch (error) { message.textContent = errorText(error); }
    finally { busy = false; render(); }
  }

  function change(id: string, draft: Draft): void {
    editable(id, draft);
    message.textContent = draft.slots.some(slot => slot === null) ? "把 h、hp 拖入空位；填满后自动检查。" : "";
    render();
    void submit(id, draft);
  }

  function render(): void {
    board.replaceChildren();
    board.setAttribute("aria-busy", String(busy));
    const state = current();
    next.hidden = readOnly || !state.complete || !exercise.nextLevelId || !options?.onNavigate;
    const build = (id: string): HTMLElement => {
      const node = state.nodes.find(item => item.id === id)!;
      const branch = element("div", "proof-branch");
      branch.dataset.goalId = id;
      const target = element("div", "proof-goal");
      target.dataset.targetId = id;
      target.style.backgroundColor = typeColor(exercise.goalVisualTypeKey!, colors);
      target.append(element("code", "goal-expression", node.expression));
      const accepted = state.steps.find(step => step.targetId === id);
      const draft = drafts.get(id) ?? (accepted ? {methodId: accepted.methodId, slots: [...accepted.arguments]} : null);
      const children = state.nodes.filter(item => item.parentId === id);
      const line = element("div", "proof-link");
      if (!readOnly) line.dataset.lineFor = id;
      line.title = readOnly ? "只读证明连接" : "将 apply 或 exact 拖到线路上；已有方法时可替换";
      line.setAttribute("aria-label", readOnly ? "证明连接" : `在 ${node.expression} 右侧线路安装方法`);
      line.setAttribute("role", "group");
      if (!draft) line.classList.add("proof-stub");
      branch.append(target, line);
      if (draft) {
        const method = methods.get(draft.methodId)!;
        const installed = element("div", "installed-method proof-method");
        installed.dataset.methodFor = id;
        installed.style.backgroundColor = categoryColor("operation", colors);
        installed.append(element("code", "", method.label));
        const select = aritySelect(method.label, draft.slots.length);
        select.disabled = busy || readOnly;
        select.addEventListener("change", () => change(id, {methodId: draft.methodId,
          slots: Array.from({length: Number(select.value)}, (_, i) => draft.slots[i] ?? null)}));
        installed.append(readOnly ? element("span", "read-only-arity", `${draft.slots.length} 个空位`) : select);
        const slots = element("div", "method-slots");
        draft.slots.forEach((term, index) => {
          const slot = element("div", "method-slot", term ? methods.get(term)?.label ?? term : "空位");
          slot.dataset.slotIndex = String(index);
          slot.style.backgroundColor = categoryColor(term ? "proof" : "placeholder", colors);
          slot.setAttribute("aria-label", `${method.label} 的第 ${index + 1} 个空位`);
          slot.addEventListener("dragover", event => {
            if (!readOnly && !busy && event.dataTransfer?.types.includes(BLOCK_MIME)) event.preventDefault();
          });
          slot.addEventListener("drop", event => {
            event.preventDefault(); event.stopPropagation();
            const block = readBlock(event);
            if (readOnly || busy || !block || block.kind !== "term" || methods.get(block.methodId)?.kind !== "term") return;
            const updated = [...draft.slots]; updated[index] = block.methodId;
            change(id, {methodId: draft.methodId, slots: updated});
          });
          slots.append(slot);
        });
        installed.append(slots);
        if (accepted) installed.append(element("p", "goal-state", `已应用 ${node.method}`));
        branch.append(installed);
        if (!accepted) {
          const tail = element("div", "proof-link proof-stub proof-tail");
          tail.setAttribute("aria-label", "方法尚未通过 Lean 检查");
          tail.title = "填满空位并通过 Lean 检查后，才能获得后续目标";
          branch.append(tail);
        }
      }
      line.addEventListener("dragover", event => {
        if (!readOnly && !busy && event.dataTransfer?.types.includes(BLOCK_MIME)) event.preventDefault();
      });
      line.addEventListener("drop", event => {
        event.preventDefault();
        const block = readBlock(event);
        if (readOnly || busy || !block || block.kind !== "tactic" || methods.get(block.methodId)?.kind !== "tactic") return;
        change(id, {methodId: block.methodId, slots: Array.from({length: block.arity}, () => null)});
      });

      if (children.length) {
        const list = element("div", "proof-children");
        if (children.length === 1) list.classList.add("single-child");
        children.forEach(child => list.append(build(child.id)));
        branch.append(list);
      }
      return branch;
    };
    board.append(build(exercise.rootGoal.id));
  }

  const load = async () => {
    try {
      const state = await getTreeState(level.id);
      history = [state];
      context.textContent = state.nodes[0]?.context ?? "";
      message.textContent = "将方法拖到目标右侧的线路上，再填入 h 或 hp。";
      render();
    } catch (error) {
      message.textContent = errorText(error);
      const retry = element("button", "check-button", "重试");
      retry.addEventListener("click", () => { board.replaceChildren(); void load(); });
      board.replaceChildren(retry);
    }
  };
  root.append(element("p", "", exercise.prompt), context, board, message);
  if (readOnly) {
    history = [options!.referenceState!];
    context.textContent = current().nodes[0]?.context ?? "";
    message.textContent = "第二关本次构建的证明树（只读）。";
    render();
  } else {
    root.append(next);
    void load();
  }
  return root;
}
