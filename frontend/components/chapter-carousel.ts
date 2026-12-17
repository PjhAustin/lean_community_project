/** Centered chapter scrolling with bounded rubber-band edges and spring snap. */
const ENTRY_RANGE_PX = 80;
const SPRING_STIFFNESS = 180;
const SPRING_DAMPING = 27;
export function enableChapterCarousel(
  strip: HTMLElement, cards: HTMLButtonElement[], onCenter?: (index: number) => void, initialIndex = 0,
): {center: (index: number) => void; canEnter: (index: number) => boolean} | undefined {
  if (!cards.length) return;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let position = 0;
  let edge = 0;
  let frame = 0;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let initialized = false;
  let suppressClickUntil = 0;
  let centers: number[] = [];
  let widths: number[] = [];
  let snapTarget: number | undefined;
  let pointer: {id: number; x: number; y: number; start: number; moved: boolean; lastX: number; time: number; velocity: number} | null = null;
  const max = () => Math.max(0, strip.scrollWidth - strip.clientWidth);
  const measure = () => {
    const origin = strip.getBoundingClientRect().left;
    centers = cards.map(card => {
      const rect = card.getBoundingClientRect();
      return rect.left + rect.width / 2 - origin + strip.scrollLeft - edge;
    });
    widths = cards.map(card => parseFloat(getComputedStyle(card).width));
  };
  const target = (index: number) => Math.max(0, Math.min(max(), centers[index]! - strip.clientWidth / 2));
  const nearest = (value: number) => cards.reduce((best, _, index) => Math.abs(target(index) - value) < Math.abs(target(best) - value) ? index : best, 0);
  const rubber = (distance: number) => 52 * distance / (160 + distance);
  const paint = () => {
    const viewportCenter = strip.scrollLeft + strip.clientWidth / 2;
    const active = nearest(strip.scrollLeft - edge);
    if (strip.dataset.centerIndex !== String(active)) onCenter?.(active);
    strip.dataset.centerIndex = String(active);
    strip.dataset.edgeOffset = String(edge);
    cards.forEach((card, index) => {
      const distance = Math.abs(centers[index]! - viewportCenter + edge);
      const scale = 1.04 - 0.18 * Math.min(1, distance / (widths[index]! + 40));
      card.style.transform = `translateX(${edge}px) scale(${scale})`;
      card.dataset.centered = String(index === active);
      if (index === active) card.setAttribute("aria-current", "true");
      else card.removeAttribute("aria-current");
    });
  };
  const apply = (value: number, elastic = true) => {
    position = value;
    const limit = max();
    strip.scrollLeft = Math.max(0, Math.min(limit, value));
    edge = value < 0 ? (elastic ? rubber(-value) : -value)
      : value > limit ? -(elastic ? rubber(value - limit) : value - limit) : 0;
    paint();
  };
  const stop = (preserveTarget = false) => {
    if (!preserveTarget) snapTarget = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(settleTimer);
  };
  const snap = (index = nearest(strip.scrollLeft - edge)) => {
    stop();
    const destination = target(index);
    let value = strip.scrollLeft - edge;
    let velocity = 0;
    let previous = performance.now();
    snapTarget = index;
    strip.dataset.settling = "true";
    if (reducedMotion) {
      snapTarget = undefined;
      apply(destination, false);
      strip.dataset.settling = "false";
      return;
    }
    const tick = (now: number) => {
      if (!strip.isConnected) { frame = 0; snapTarget = undefined; return; }
      const dt = Math.min((now - previous) / 1000, 0.032);
      previous = now;
      velocity += (-SPRING_STIFFNESS * (value - destination) - SPRING_DAMPING * velocity) * dt;
      value += velocity * dt;
      if (Math.abs(value - destination) < 0.35 && Math.abs(velocity) < 4) {
        frame = 0;
        snapTarget = undefined;
        apply(destination, false);
        strip.dataset.settling = "false";
        return;
      }
      apply(value, false);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };
  const schedule = (delay: number) => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { if (!pointer && !frame) snap(); }, delay);
  };

  strip.addEventListener("pointerdown", event => {
    if (event.button !== 0 || pointer) return;
    // A click freezes the spring; retain its target until the click fires.
    stop(true);
    position = strip.scrollLeft - edge;
    suppressClickUntil = 0;
    pointer = {id: event.pointerId, x: event.clientX, y: event.clientY, start: position,
      moved: false, lastX: event.clientX, time: performance.now(), velocity: 0};
  });
  strip.addEventListener("pointermove", event => {
    if (!pointer || event.pointerId !== pointer.id) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!pointer.moved && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
      pointer.moved = true;
      snapTarget = undefined;
      strip.setPointerCapture(event.pointerId);
      strip.classList.add("is-dragging");
    }
    if (!pointer.moved) return;
    event.preventDefault();
    const now = performance.now();
    pointer.velocity = (pointer.lastX - event.clientX) / Math.max(1, now - pointer.time);
    pointer.lastX = event.clientX;
    pointer.time = now;
    apply(pointer.start - dx);
  });
  const finishPointer = (event: PointerEvent) => {
    if (!pointer || pointer.id !== event.pointerId) return;
    const gesture = pointer;
    pointer = null;
    strip.classList.remove("is-dragging");
    if (strip.hasPointerCapture(event.pointerId)) strip.releasePointerCapture(event.pointerId);
    if (gesture.moved) {
      suppressClickUntil = performance.now() + 350;
      const projection = performance.now() - gesture.time < 80
        ? Math.max(-160, Math.min(160, gesture.velocity * 140)) : 0;
      snap(nearest(strip.scrollLeft - edge + projection));
    }
  };
  strip.addEventListener("pointerup", finishPointer);
  strip.addEventListener("pointercancel", event => { if (pointer) pointer.velocity = 0; finishPointer(event); });
  strip.addEventListener("lostpointercapture", event => {
    // Touch initially captures to the card. Transferring it to the strip
    // emits a bubbling lost-capture event for that card, not a gesture end.
    if (event.target === strip) finishPointer(event);
  });
  strip.addEventListener("pointerleave", () => { if (pointer && !pointer.moved) pointer = null; });
  strip.addEventListener("click", event => {
    if (event.detail > 0 && performance.now() < suppressClickUntil) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, true);
  strip.addEventListener("dragstart", event => event.preventDefault());
  strip.addEventListener("wheel", event => {
    if (event.ctrlKey || pointer) return;
    event.preventDefault();
    stop();
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1;
    apply(position + delta * factor);
    schedule(140);
  }, {passive: false});
  strip.addEventListener("scroll", () => {
    paint();
    if (!pointer && !frame) {
      position = strip.scrollLeft - edge;
      schedule(220);
    }
  }, {passive: true});
  strip.addEventListener("keydown", event => {
    const focused = cards.indexOf(event.target as HTMLButtonElement);
    let index = focused >= 0 ? focused : nearest(strip.scrollLeft - edge);
    if (event.target === strip && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      cards[index]?.click();
      return;
    }
    if (event.key === "ArrowRight") index++;
    else if (event.key === "ArrowLeft") index--;
    else if (event.key === "Home") index = 0;
    else if (event.key === "End") index = cards.length - 1;
    else return;
    event.preventDefault();
    const destination = Math.max(0, Math.min(cards.length - 1, index));
    // The focused chapter must match the one Enter will open, even mid-snap.
    if (focused !== destination) cards[destination]?.focus({preventScroll: true});
    else snap(destination);
  });
  strip.addEventListener("focusin", event => {
    if (pointer) return;
    const index = cards.indexOf(event.target as HTMLButtonElement);
    if (index >= 0) snap(index);
  });
  const refresh = () => {
    if (!strip.isConnected) {
      if (initialized) { stop(); resize.disconnect(); }
      return;
    }
    if (!strip.clientWidth) return;
    const index = Number(strip.dataset.centerIndex ?? initialIndex);
    stop();
    measure();
    initialized = true;
    apply(target(Math.min(cards.length - 1, index)), false);
    strip.dataset.settling = "false";
  };
  const resize = new ResizeObserver(refresh);
  resize.observe(strip);
  for (const card of cards) resize.observe(card);
  // Align the newly mounted cards before a returning screen is captured.
  queueMicrotask(() => { if (strip.isConnected && !initialized) refresh(); });
  return {
    center: index => snap(Math.max(0, Math.min(cards.length - 1, index))),
    canEnter: index => {
      const card = cards[index];
      if (!card || !initialized) return false;
      const rect = card.getBoundingClientRect();
      const middle = strip.getBoundingClientRect().left + strip.clientWidth / 2;
      const distance = Math.abs(rect.left + rect.width / 2 - middle);
      return distance < 1 || (snapTarget === index && distance <= ENTRY_RANGE_PX);
    },
  };
}
