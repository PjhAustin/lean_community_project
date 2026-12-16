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
    const width = window.innerWidth, height = window.innerHeight;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const rectangles = holes().map(el => {
      const r = el.getBoundingClientRect();
      const padX = 9;
      // Context rows are adjacent: vertical padding would reveal another line.
      const padY = el.classList.contains('proof-context-line') ? 0 : 9;
      return {x: Math.max(0, r.left-padX), y: Math.max(0,r.top-padY), right: Math.min(width,r.right+padX), bottom: Math.min(height,r.bottom+padY)};
    }).filter(r => r.right > r.x && r.bottom > r.y);
    mask.setAttribute('d', `M0 0H${width}V${height}H0Z` + rectangles.map(r => `M${r.x} ${r.y}H${r.right}V${r.bottom}H${r.x}Z`).join(''));
    const anchor = rectangles[0];
    const panelWidth = Math.min(360, width-32);
    panel.style.width = `${panelWidth}px`;
    let left = anchor ? anchor.right + 24 : width * .54;
    let top = anchor ? anchor.y - 12 : Math.min(150, height*.15);
    // For the apply card, use the open space immediately to its right.
    if (left + panelWidth > width-16) left = Math.max(16, (anchor?.x ?? width)-panelWidth-24);
    left = Math.max(16, Math.min(width-panelWidth-16, left));
    panel.style.maxHeight = "";
    const panelHeight = panel.offsetHeight;
    const intervals = rectangles.filter(r => left < r.right && left+panelWidth > r.x).sort((a,b) => a.y-b.y);
    const gaps: {start:number; end:number}[] = [];
    let start = 16;
    for (const r of intervals) {
      if (r.y-16 > start) gaps.push({start, end:r.y-16});
      start = Math.max(start, r.bottom+16);
    }
    if (height-16 > start) gaps.push({start,end:height-16});
    const fits = gaps.filter(g => g.end-g.start >= panelHeight);
    if (fits.length) {
      top = fits.map(g => Math.max(g.start, Math.min(g.end-panelHeight, top))).sort((a,b) => Math.abs(a-top)-Math.abs(b-top))[0]!;
    } else if (gaps.length) {
      const gap = gaps.sort((a,b) => (b.end-b.start)-(a.end-a.start))[0]!;
      top = gap.start;
      panel.style.maxHeight = `${Math.max(80,gap.end-gap.start)}px`;
    }
    top = Math.max(16, Math.min(height-panel.offsetHeight-16, top));
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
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
    for (const el of holes()) observer.observe(el);
    const target = holes()[0];
    if (target) target.scrollIntoView({block: 'nearest', inline: 'nearest'});
    schedule();
    (next.hidden ? panel : next).focus({preventScroll:true});
  };
  next.addEventListener('click', () => {if (index < steps.length-1) {index++; show();} else done();});
  const focus = (event: FocusEvent) => {if (active && !inside(event.target)) (next.hidden ? panel : next).focus({preventScroll:true});};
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
    window.removeEventListener('resize', schedule);
    window.removeEventListener('scroll', schedule, true);
    window.removeEventListener('focusin', focus, true);
    window.removeEventListener('keydown', keyboard, true);
    overlay.remove(); document.body.classList.remove('has-proof-guide');
    if (!signal?.aborted) onDone?.();
  };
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
