import type { Colors, ProofMethod } from "../models.js";
import { element } from "./dom.js";
import { categoryColor } from "../color-resolver.js";

export const BLOCK_MIME = "application/x-lean-proof-block";
export interface DragBlock { methodId: string; kind: "tactic" | "term"; arity: number }

export function readBlock(event: DragEvent): DragBlock | null {
  try {
    const value = JSON.parse(event.dataTransfer?.getData(BLOCK_MIME) ?? "");
    if (typeof value.methodId !== "string" || !["tactic", "term"].includes(value.kind) || ![1, 2].includes(value.arity)) return null;
    return value;
  } catch { return null; }
}

export function aritySelect(label: string, value: number): HTMLSelectElement {
  const select = element("select", "arity-select");
  select.setAttribute("aria-label", `${label} 的空位数量`);
  for (const count of [1, 2]) {
    const option = element("option", "", `${count} 个空位`);
    option.value = String(count);
    select.append(option);
  }
  select.value = String(value);
  return select;
}

export function methodBook(methods: ProofMethod[], colors: Colors, draggable: boolean, explain = false): HTMLElement {
  const book = element("div", "method-book");
  if (!methods.length) book.append(element("p", "", "本关未配置可用方法。"));
  for (const method of methods) {
    if (explain) {
      const button = element("button", "method-item method-code-button");
      button.dataset.methodId = method.id;
      button.type = "button";
      button.append(element("code", "", method.label));
      button.style.backgroundColor = categoryColor(method.kind === "term" ? "proof" : "operation", colors);
      button.setAttribute("aria-expanded", "false");
      const examples = element("div", "method-code-examples");
      examples.hidden = true;
      for (const code of method.codeExamples ?? []) {
        const pre = element("pre"); pre.append(element("code", "", code)); examples.append(pre);
      }
      if (!examples.childNodes.length) examples.append(element("p", "", "尚未配置代码写法。"));
      button.addEventListener("click", () => { examples.hidden = !examples.hidden; button.setAttribute("aria-expanded", String(!examples.hidden)); });
      book.append(button, examples);
      continue;
    }
    const item = element("div", "method-item");
    item.dataset.methodId = method.id;
    item.draggable = draggable;
    item.append(element("code", "", method.label));
    const select = method.kind === "term" ? null : aritySelect(method.label, 1);
    if (select) item.append(select);
    item.style.backgroundColor = categoryColor(method.kind === "term" ? "proof" : "operation", colors);
    item.addEventListener("dragstart", event => {
      event.dataTransfer?.setData(BLOCK_MIME, JSON.stringify({methodId: method.id, kind: method.kind, arity: Number(select?.value ?? 1)}));
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
    });
    book.append(item);
  }
  return book;
}
