import { icon } from "./graphics.js";
import type { Colors, ProofMethod } from "../models.js";
import { element } from "./dom.js";
import { categoryColor } from "../color-resolver.js";
import type { DragPayload, PointerDragManager } from "./drag-manager.js";

export const BLOCK_MIME = "application/x-lean-proof-block";
export interface DragBlock { methodId: string; kind: "tactic" | "term"; arity: number }

export function readBlock(event: DragEvent): DragBlock | null {
  try {
    const value = JSON.parse(event.dataTransfer?.getData(BLOCK_MIME) ?? "");
    if (typeof value.methodId !== "string" || !["tactic", "term"].includes(value.kind) || ![1, 2, 3].includes(value.arity)) return null;
    return value;
  } catch { return null; }
}

export function arityStepper(
  label: string,
  value: number,
  onChange: (next: number) => void,
  disabled = false,
  maximum = 2,
): HTMLElement {
  const wrap = element("div", "arity-stepper");
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", `${label} 的空位数量`);
  wrap.dataset.arity = String(value);

  const minus = element("button", "arity-btn", "−");
  minus.type = "button";
  minus.setAttribute("aria-label", `减少 ${label} 的空位`);
  minus.disabled = disabled || value <= 1;

  const display = element("span", "arity-value", `${value} 个空位`);
  display.setAttribute("aria-live", "polite");

  const plus = element("button", "arity-btn", "+");
  plus.type = "button";
  plus.setAttribute("aria-label", `增加 ${label} 的空位`);
  plus.disabled = disabled || value >= maximum;

  minus.addEventListener("click", event => {
    event.stopPropagation();
    if (value > 1) onChange(value - 1);
  });
  plus.addEventListener("click", event => {
    event.stopPropagation();
    if (value < maximum) onChange(value + 1);
  });

  wrap.append(minus, display, plus);
  return wrap;
}

export interface MethodBookOptions {
  dragManager?: PointerDragManager;
  hypotheses?: { name: string; type: string }[];
  getSelected?: () => DragPayload | null;
  onSelect?: (payload: DragPayload) => void;
  onArityChange?: (methodId: string, arity: number) => void;
}

// Only reveal a local proof once it occurs in the context returned by Lean.
export function visibleProofMethods(methods: ProofMethod[], context: string, goal?: string): Set<string> {
  const bound = new Set(context.split("\n").flatMap(line => {
    const colon = line.indexOf(":");
    return colon < 0 ? [] : line.slice(0, colon).trim().split(/\s+/);
  }));
  const localTerms = new Set(methods.flatMap(m => m.introduces ? [m.introduces] : []));
  // Fixed binder names follow the order of introductions in this exercise.
  const nextIntro = methods.find(m => m.introduces && !bound.has(m.introduces));
  return new Set(methods.filter(m => {
    if (m.introduces) return m === nextIntro && (goal === undefined || goal.includes("→"));
    return !localTerms.has(m.id) || bound.has(m.id);
  }).map(m => m.id));
}

export function methodBook(
  methods: ProofMethod[],
  colors: Colors,
  draggable: boolean,
  explain = false,
  options?: MethodBookOptions,
): HTMLElement {
  const book = element("div", "method-book");
  if (!methods.length) {
    book.append(element("p", "empty-hint", "本关未配置可用方法。"));
    return book;
  }

  if (explain) {
    const hasIntro = methods.some(method => method.introduces);
    for (const method of methods) {
      if (!hasIntro && method.kind === "term" && method.id === "h") continue;
      const button = element("button", "method-item method-code-button");
      button.dataset.methodId = method.id;
      button.type = "button";
      const header = element("span", "method-item-head");
      header.append(element("code", "", method.introduces ? `intro ${method.introduces}` : method.label), icon("more"));
      button.append(header);
      button.style.backgroundColor = categoryColor(method.kind === "term" ? "proof" : "operation", colors);
      button.setAttribute("aria-expanded", "false");
      const examples = element("div", "method-code-examples");
      examples.hidden = true;
      for (const code of method.codeExamples ?? []) {
        const pre = element("pre");
        pre.append(element("code", "", code));
        examples.append(pre);
      }
      if (!examples.childNodes.length) examples.append(element("p", "", "尚未配置代码写法。"));
      button.addEventListener("click", () => {
        examples.hidden = !examples.hidden;
        button.setAttribute("aria-expanded", String(!examples.hidden));
      });
      book.append(button, examples);
    }
    return book;
  }

  const arityMap = new Map<string, number>(
    methods.filter(m => m.kind === "tactic").map(m => [m.id, m.initialArguments ?? 1]),
  );

  for (const method of methods) {
    const bg = categoryColor(method.kind === "term" ? "proof" : "operation", colors);
    const item = element("div", `method-item method-item-${method.kind}`);
    item.dataset.methodId = method.id;
    item.dataset.kind = method.kind;
    if (method.introduces) item.dataset.introduces = method.introduces;
    item.tabIndex = draggable ? 0 : -1;
    if (draggable) {
      item.setAttribute("role", "button");
      item.setAttribute("aria-pressed", "false");
    }
    item.style.backgroundColor = bg;

    const mainRow = element("div", "method-item-row");
    const display = method.introduces ? `${method.label} ${method.introduces}` : method.label;
    mainRow.append(element("code", "", display));

    let stepperHost: HTMLElement | null = null;
    const rebuildStepper = () => {
      if (!stepperHost) return;
      const currentArity = arityMap.get(method.id) ?? 1;
      item.dataset.arity = String(currentArity);
      const nextStepper = arityStepper(method.label, currentArity, next => {
        arityMap.set(method.id, next);
        rebuildStepper();
        options?.onArityChange?.(method.id, next);
      }, false, method.maxArguments);
      stepperHost.replaceChildren(nextStepper);
    };

    if (draggable && method.kind === "tactic" && !method.introduces && method.maxArguments !== 1) {
      stepperHost = element("div", "method-stepper-host");
      mainRow.append(stepperHost);
      rebuildStepper();
    }

    item.append(mainRow);

    const getPayload = (): DragPayload => ({
      methodId: method.id,
      kind: method.kind,
      label: display,
      arity: method.introduces ? 0 : arityMap.get(method.id) ?? 1,
      backgroundColor: bg,
    });

    if (draggable && options?.dragManager) {
      options.dragManager.attachSource(item, getPayload);
    } else if (draggable) {
      item.draggable = true;
      item.addEventListener("dragstart", event => {
        event.dataTransfer?.setData(BLOCK_MIME, JSON.stringify({
          methodId: method.id,
          kind: method.kind,
          arity: arityMap.get(method.id) ?? 1,
        }));
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
      });
    }

    if (draggable) {
      item.addEventListener("keydown", event => {
        if (event.target !== item) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          options?.onSelect?.(getPayload());
        }
      });
    }

    book.append(item);
  }

  return book;
}
