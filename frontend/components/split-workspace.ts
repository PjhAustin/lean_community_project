import { element } from "./dom.js";

export function splitWorkspace(panes: HTMLElement[]): HTMLElement {
  const frame = element("div", "split-frame");
  const workspace = element("div", "split-workspace");
  const ratios = [0.5, 0.3, 0.2];
  const handles: HTMLElement[] = [];
  const update = () => {
    workspace.style.gridTemplateColumns = ratios.map(ratio => `minmax(0, ${ratio}fr)`).join(" 8px ");
    workspace.dataset.ratios = ratios.join(",");
    handles.forEach((handle, index) => handle.setAttribute("aria-valuenow", String(Math.round(ratios.slice(0, index + 1).reduce((a, b) => a + b, 0) * 100))));
  };
  panes.forEach((pane, index) => {
    pane.classList.add("split-pane");
    workspace.append(pane);
    if (index === panes.length - 1) return;
    const handle = element("div", "pane-divider");
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-label", index === 0 ? "调整证明树与代码宽度" : "调整代码与 Lean Info 宽度");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-valuemin", "8");
    handle.setAttribute("aria-valuemax", "92");
    handle.tabIndex = 0;
    let drag: {x: number; left: number; right: number; width: number} | null = null;
    const change = (left: number, total: number) => {
      ratios[index] = Math.max(0.08, Math.min(total - 0.08, left));
      ratios[index + 1] = total - ratios[index]!;
      update();
    };
    handle.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      event.preventDefault();
      drag = {x: event.clientX, left: ratios[index]!, right: ratios[index + 1]!, width: workspace.clientWidth - 16};
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener("pointermove", event => {
      if (drag) change(drag.left + (event.clientX - drag.x) / drag.width, drag.left + drag.right);
    });
    for (const eventName of ["pointerup", "pointercancel"]) handle.addEventListener(eventName, () => { drag = null; });
    handle.addEventListener("keydown", event => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      change(ratios[index]! + (event.key === "ArrowRight" ? 0.02 : -0.02), ratios[index]! + ratios[index + 1]!);
    });
    handles.push(handle);
    workspace.append(handle);
  });
  update();
  frame.append(workspace);
  return frame;
}
