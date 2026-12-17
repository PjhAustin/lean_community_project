import type { GuideRect } from "./guide-layout.js";

const ease = (t: number) => t*t*(3 - 2*t);

function path(width: number, height: number, areas: GuideRect[]): string {
  return `M0 0H${width}V${height}H0Z` + areas.map(({x, y, right, bottom}) => {
    const r = Math.min(10, (right-x)/2, (bottom-y)/2);
    return `M${x+r} ${y}H${right-r}Q${right} ${y} ${right} ${y+r}V${bottom-r}Q${right} ${bottom} ${right-r} ${bottom}H${x+r}Q${x} ${bottom} ${x} ${bottom-r}V${y+r}Q${x} ${y} ${x+r} ${y}Z`;
  }).join("");
}

function blend(a: GuideRect, b: GuideRect, t: number): GuideRect {
  const mix = (start: number, end: number) => start + (end-start)*t;
  return {x: mix(a.x,b.x), y: mix(a.y,b.y), right: mix(a.right,b.right), bottom: mix(a.bottom,b.bottom)};
}

/** A new spotlight slides in at full size from the closest viewport edge. */
function offscreen(area: GuideRect, width: number, height: number): GuideRect {
  const {x, y, right, bottom} = area;
  const distance = Math.min(right, width-x, bottom, height-y);
  if (distance === right) return {...area, x: x-right, right: 0};
  if (distance === width-x) return {...area, x: width, right: right+distance};
  if (distance === bottom) return {...area, y: y-bottom, bottom: 0};
  return {...area, y: height, bottom: bottom+distance};
}

export function guideFrame(from: GuideRect[], to: GuideRect[], progress: number, width: number, height: number): GuideRect[] {
  if (progress <= 0) return from;
  if (progress >= 1) return to;
  const t = ease(progress);
  return to.map((target, i) => blend(from[i] ?? offscreen(target, width, height), target, t));
}

export function guideMotion(svg: SVGSVGElement, panel: HTMLElement, reduced: MediaQueryList) {
  const makePath = () => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", "path");
    node.setAttribute("fill-rule", "evenodd");
    svg.append(node);
    return node;
  };
  const shade = makePath();
  // Pointer access changes immediately, even while the visible mask is moving.
  const hit = makePath();
  hit.setAttribute("class", "guide-hit-area");
  let visible: GuideRect[] = [];
  let frame = 0;
  let target: {width: number; height: number; areas: GuideRect[]; path: string; left: number; top: number};
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    panel.style.transform = "";
  };
  function update(width: number, height: number, areas: GuideRect[], previous?: DOMRect) {
    const sameViewport = target?.width === width && target.height === height;
    target = {width, height, areas, path: path(width, height, areas),
      left: panel.offsetLeft, top: panel.offsetTop};
    hit.setAttribute("d", target.path);
    // Installing a method and verifying a proof both resize the tree. Auto-fit
    // runs after show(), so follow its revised destination on the original clock.
    if (!previous && frame && sameViewport && !reduced.matches) return;
    stop();
    if (!previous || reduced.matches) {
      visible = areas;
      shade.setAttribute("d", target.path);
      return;
    }
    const from = visible;
    const start = performance.now();
    // Paired source and drop targets change together with the 320ms goal reveal.
    const duration = from.length > 1 && areas.length > 1 ? 320 : 260;
    const tick = (now: number) => {
      const progress = reduced.matches ? 1 : Math.max(0, (now-start)/duration);
      visible = guideFrame(from, target.areas, progress, width, height);
      if (progress >= 1) {
        shade.setAttribute("d", target.path);
        stop();
        return;
      }
      const dx = previous.left - target.left, dy = previous.top - target.top;
      const remaining = 1 - ease(progress);
      panel.style.transform = `translate(${dx * remaining}px, ${dy * remaining}px)`;
      shade.setAttribute("d", path(width, height, visible));
      frame = requestAnimationFrame(tick);
    };
    tick(start);
  }
  return {update, stop};
}
