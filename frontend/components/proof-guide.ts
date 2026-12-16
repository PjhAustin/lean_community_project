import { placeGuide } from "./guide-layout.js";
import {element} from "./dom.js";
import {markdownView} from "./markdown.js";

interface SpotlightStep { text: string; focus: string; advance: string }
interface GuideOptions {
  label?: string;
  kind?: string;
  finishLabel?: string;
  allowTargetKeyboard?: boolean;
  observeRoot?: HTMLElement;
}

/** Spotlight holes follow live elements, never screenshot coordinates. */
export function proofGuide<S extends SpotlightStep>(steps: S[], targets: (focus: S['focus']) => HTMLElement[], signal: AbortSignal | undefined, onDone?: () => void, options: GuideOptions = {}) {
  let index = 0;
  let active = true;
  let frame = 0;
  const overlay = element('div', 'proof-guide');
  overlay.dataset.kind = options.kind ?? 'tree';
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const mask = document.createElementNS(ns, 'path');
  mask.setAttribute('fill-rule', 'evenodd');
  svg.append(mask);
  const panel = element('section', 'proof-guide-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', options.label ?? '第一次证明引导');
  panel.tabIndex = -1;
  const count = element('p', 'proof-guide-count');
  const text = element('div', 'proof-guide-text');
  const feedback = element('p', 'proof-guide-feedback');
  feedback.setAttribute('role','status');
  feedback.hidden = true;
  const next = element('button', 'check-button', '下一步');
  next.type = 'button';
  panel.append(count, text, feedback, next);
  overlay.append(svg, panel);
  document.body.append(overlay);
  document.body.classList.add('has-proof-guide');
  const step = () => steps[index]!;
  const holes = () => targets(step().focus).filter(el => el.isConnected);
  const inside = (target: EventTarget | null) => target instanceof Node && (panel.contains(target) || holes().some(el => el.contains(target)));
  const update = () => {
    frame = 0;
    if (!active) return;
    const width = overlay.clientWidth, height = overlay.clientHeight;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const rectangles = holes().map(el => {
      const r = el.getBoundingClientRect();
      const pad = el.classList.contains("proof-context-line") ? 3 : 6;
      const area = {x: Math.max(0,r.left-pad), y: Math.max(0,r.top-pad),
        right: Math.min(width,r.right+pad), bottom: Math.min(height,r.bottom+pad)};
      // Clip the spotlight to the visible part of each scrollable pane.
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.overflowX === "visible" && style.overflowY === "visible") continue;
        const clip = parent.getBoundingClientRect();
        if (style.overflowX !== "visible") {
          area.x = Math.max(area.x, clip.left);
          area.right = Math.min(area.right, clip.right);
        }
        if (style.overflowY !== "visible") {
          area.y = Math.max(area.y, clip.top);
          area.bottom = Math.min(area.bottom, clip.bottom);
        }
      }
      return area;
    }).filter(r => r.right > r.x && r.bottom > r.y);
    const frames = rectangles.map(({x,y,right,bottom}) => {
      const r = Math.min(10, (right-x)/2, (bottom-y)/2);
      return `M${x+r} ${y}H${right-r}Q${right} ${y} ${right} ${y+r}V${bottom-r}Q${right} ${bottom} ${right-r} ${bottom}H${x+r}Q${x} ${bottom} ${x} ${bottom-r}V${y+r}Q${x} ${y} ${x+r} ${y}Z`;
    });
    mask.setAttribute('d', `M0 0H${width}V${height}H0Z` + frames.join(''));
    const measure = (panelWidth: number) => {
      panel.style.width = `${panelWidth}px`;
      const heightNeeded = panel.offsetHeight;
      return { width: panelWidth, heightNeeded, ...placeGuide(width, height, panelWidth, heightNeeded, rectangles) };
    };
    panel.style.maxHeight = "";
    let layout = measure(Math.min(360, width - 32));
    // A shorter screen may have room beside the task, but none above or below it.
    if (layout.maxHeight < layout.heightNeeded && layout.width > 252) {
      const compact = measure(252);
      if (compact.maxHeight / compact.heightNeeded > layout.maxHeight / layout.heightNeeded) layout = compact;
    }
    panel.style.width = `${layout.width}px`;
    panel.style.maxHeight = `${layout.maxHeight}px`;
    panel.style.left = `${layout.left}px`;
    panel.style.top = `${layout.top}px`;
  };
  const schedule = () => {if (active && !frame) frame = requestAnimationFrame(update);};
  const observer = new ResizeObserver(schedule);
  const mutations = new MutationObserver(schedule);
  const show = () => {
    overlay.dataset.step = String(index+1);
    count.textContent = `${index+1} / ${steps.length}`;
    text.replaceChildren(markdownView(step().text));
    feedback.textContent = ""; feedback.hidden = true;
    next.hidden = step().advance !== 'next';
    next.textContent = index === steps.length-1 ? (options.finishLabel ?? '开始尝试') : '下一步';
    observer.disconnect();
    observer.observe(panel);
    const targets = holes();
    for (const target of targets) {
      observer.observe(target);
      target.scrollIntoView({block: "nearest", inline: "nearest"});
    }
    panel.scrollTop = 0;
    update();
    const focusTarget = step().advance === "click_method" ? targets[0] : null;
    (focusTarget ?? (next.hidden ? panel : next)).focus({preventScroll: true});
  };
  next.addEventListener('click', () => {if (step().advance !== 'next') return; if (index < steps.length-1) {index++; show();} else done();});
  const focus = (event: FocusEvent) => {
    if (!active || inside(event.target)) return;
    const method = step().advance === "click_method" ? holes()[0] : null;
    (method ?? (next.hidden ? panel : next)).focus({preventScroll:true});
  };
  const blockOutside = (event: Event) => {
    if (active && (!inside(event.target) || (event.target instanceof Element && event.target.closest(".arity-stepper")))) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  const keyboard = (event: KeyboardEvent) => {
    if (!active) return;
    if (!inside(event.target) || (!options.allowTargetKeyboard && !panel.contains(event.target as Node) && (event.key === 'Enter' || event.key === ' '))) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  };
  const done = () => {
    if (!active) return;
    active = false;
    cancelAnimationFrame(frame);
    observer.disconnect(); mutations.disconnect();
    window.removeEventListener('pointerdown', blockOutside, true);
    window.removeEventListener('click', blockOutside, true);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('scroll', schedule, true);
    window.removeEventListener('focusin', focus, true);
    window.removeEventListener('keydown', keyboard, true);
    overlay.remove(); document.body.classList.remove('has-proof-guide');
    if (!signal?.aborted) onDone?.();
  };
  window.addEventListener('pointerdown', blockOutside, true);
  window.addEventListener('click', blockOutside, true);
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', schedule, true);
  window.addEventListener('focusin', focus, true);
  window.addEventListener('keydown', keyboard, true);
  const observedRoot = options.observeRoot ?? document.querySelector('.live-tree');
  if (observedRoot) mutations.observe(observedRoot, {childList:true,subtree:true,attributes:true,attributeFilter:['style', 'hidden']});
  signal?.addEventListener('abort', done, {once:true});
  show();
  return {
    get active() {return active;},
    accepts(methodId: string, arity: number) {
      return active && (step().advance === 'drop_apply' ? methodId === 'apply' && arity === 1 : step().advance === 'drop_h' && methodId === 'h');
    },
    get waitingForH() {return active && step().advance === 'drop_h';},
    setStatus(message: string) {feedback.textContent = message; feedback.hidden = !message; schedule();},
    completeInteraction() {
      if (active && step().advance === 'click_method') {
        if (index < steps.length-1) {index++; show();} else done();
      }
    },
    completeDrop() {
      if (active && step().advance === 'drop_apply') {
        if (index < steps.length-1) {index++; show();} else done();
      }
    },
    completeVerification() {
      if (active && step().advance === 'drop_h') {
        if (index < steps.length-1) {index++; show();} else done();
      }
    },
  };
}
