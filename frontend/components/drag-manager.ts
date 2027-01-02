export interface DragPayload {
  methodId: string;
  kind: "tactic" | "term";
  label: string;
  arity: number;
  backgroundColor: string;
  sourceSlot?: { targetId: string; slotIndex: number };
}

export interface DropCandidate {
  element: HTMLElement;
  // A spotlight can cover more than the link that displays the snap preview.
  hitArea?: HTMLElement;
  kind: "tactic" | "term";
  targetId: string;
  slotIndex?: number;
  label: string;
}

export interface DragManagerCallbacks {
  getCandidates(payload: DragPayload): DropCandidate[];
  onDrop(payload: DragPayload, candidate: DropCandidate): void;
  onInvalidDrop(payload: DragPayload): void;
  onClickSelect(payload: DragPayload): void;
  onDragStateChange?(active: DragPayload | null, snapped: DropCandidate | null): void;
}

const DRAG_THRESHOLD_PX = 6;
const SNAP_PADDING_PX = 34;

export class PointerDragManager {
  private active: {
    pointerId: number;
    originEl: HTMLElement;
    startX: number;
    startY: number;
    dragging: boolean;
    payload: DragPayload;
    ghost: HTMLElement | null;
    candidates: DropCandidate[];
    snapped: DropCandidate | null;
  } | null = null;

  private suppressClickUntil = 0;

  constructor(private readonly callbacks: DragManagerCallbacks) {
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("blur", this.handleWindowBlur);
  }

  destroy(): void {
    this.cancel();
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("blur", this.handleWindowBlur);
  }

  isDragging(): boolean {
    return Boolean(this.active?.dragging);
  }

  attachSource(el: HTMLElement, getPayload: () => DragPayload | null): void {
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", event => {
      if (event.button !== 0 || this.active) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("button, select, input, a")) return;
      const payload = getPayload();
      if (!payload) return;
      event.stopPropagation();
      this.active = {
        pointerId: event.pointerId,
        originEl: el,
        startX: event.clientX,
        startY: event.clientY,
        dragging: false,
        payload,
        ghost: null,
        candidates: [],
        snapped: null,
      };
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic pointer events in tests may not support capture.
      }
    });

    el.addEventListener("pointermove", event => {
      if (!this.active || event.pointerId !== this.active.pointerId) return;
      const dx = event.clientX - this.active.startX;
      const dy = event.clientY - this.active.startY;
      if (!this.active.dragging) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        this.beginDrag(event);
      }
      event.preventDefault();
      this.updateDrag(event.clientX, event.clientY);
    });

    const finish = (event: PointerEvent) => {
      if (!this.active || event.pointerId !== this.active.pointerId) return;
      const current = this.active;
      if (el.hasPointerCapture(event.pointerId)) {
        try { el.releasePointerCapture(event.pointerId); } catch {}
      }
      if (!current.dragging) {
        this.active = null;
        this.callbacks.onClickSelect(current.payload);
        return;
      }
      this.suppressClickUntil = performance.now() + 250;
      this.updateDrag(event.clientX, event.clientY);
      const snapped = current.snapped;
      if (!snapped && current.ghost && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const ghost = current.ghost;
        current.ghost = null;
        const origin = current.originEl.getBoundingClientRect();
        const end = `translate3d(${origin.left + origin.width/2}px, ${origin.top + origin.height/2}px, 0) translate(-50%, -50%) scale(.85)`;
        const animation = ghost.animate([{transform: ghost.style.transform}, {transform: end, opacity: .25}],
          {duration: 230, easing: "cubic-bezier(.18,.75,.26,1)"});
        animation.onfinish = animation.oncancel = () => ghost.remove();
      }
      const payload = current.payload;
      this.cleanup();
      if (snapped) {
        this.callbacks.onDrop(payload, snapped);
      } else {
        this.callbacks.onInvalidDrop(payload);
      }
    };

    el.addEventListener("pointerup", finish);
    el.addEventListener("pointercancel", event => {
      if (!this.active || event.pointerId !== this.active.pointerId) return;
      this.cancel();
    });
    el.addEventListener("lostpointercapture", event => {
      if (!this.active || event.pointerId !== this.active.pointerId) return;
      if (this.active.dragging) this.cancel();
    });
    el.addEventListener("click", event => {
      if (performance.now() < this.suppressClickUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
    el.addEventListener("dragstart", event => event.preventDefault());
  }

  cancel(): void {
    if (!this.active) return;
    const { originEl, pointerId } = this.active;
    if (originEl.hasPointerCapture(pointerId)) {
      try { originEl.releasePointerCapture(pointerId); } catch {}
    }
    this.cleanup();
  }

  private beginDrag(event: PointerEvent): void {
    if (!this.active) return;
    this.active.dragging = true;
    const { payload } = this.active;
    const ghost = document.createElement("div");
    ghost.className = `drag-ghost drag-ghost-${payload.kind}`;
    ghost.style.backgroundColor = payload.backgroundColor;
    const code = document.createElement("code");
    code.textContent = payload.label;
    ghost.append(code);
    if (payload.kind === "tactic" && payload.arity > 0) {
      const badge = document.createElement("span");
      badge.className = "drag-ghost-meta";
      badge.textContent = `${payload.arity} 槽`;
      ghost.append(badge);
    }
    document.body.append(ghost);
    document.body.classList.add("is-block-dragging");
    this.active.ghost = ghost;
    this.active.candidates = this.callbacks.getCandidates(payload);
    for (const candidate of this.active.candidates) {
      candidate.element.classList.add("drop-eligible");
    }
    this.callbacks.onDragStateChange?.(payload, null);
    this.updateDrag(event.clientX, event.clientY);
  }

  private updateDrag(clientX: number, clientY: number): void {
    if (!this.active || !this.active.ghost) return;
    const ghost = this.active.ghost;
    ghost.style.transform = `translate3d(${clientX}px, ${clientY}px, 0) translate(-50%, -50%)`;

    let best: DropCandidate | null = null;
    let bestDistance = Infinity;
    for (const candidate of this.active.candidates) {
      const rect = (candidate.hitArea ?? candidate.element).getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const clip = candidate.element.closest(".proof-canvas")?.getBoundingClientRect();
      if (clip && (clientX < clip.left || clientX > clip.right || clientY < clip.top || clientY > clip.bottom
        || rect.right <= clip.left || rect.left >= clip.right || rect.bottom <= clip.top || rect.top >= clip.bottom)) continue;
      const expandedLeft = rect.left - SNAP_PADDING_PX;
      const expandedRight = rect.right + SNAP_PADDING_PX;
      const expandedTop = rect.top - SNAP_PADDING_PX;
      const expandedBottom = rect.bottom + SNAP_PADDING_PX;
      if (clientX < expandedLeft || clientX > expandedRight || clientY < expandedTop || clientY > expandedBottom) {
        continue;
      }
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dist = Math.hypot(clientX - cx, clientY - cy);
      if (dist < bestDistance) {
        bestDistance = dist;
        best = candidate;
      }
    }

    if (best !== this.active.snapped) {
      this.active.snapped?.element.classList.remove("drop-snapped");
      this.active.snapped?.element.removeAttribute("data-snap-preview");
      this.active.snapped = best;
      if (best) {
        best.element.classList.add("drop-snapped");
        best.element.setAttribute("data-snap-preview", this.active.payload.label);
        ghost.classList.add("is-snapped");
      } else {
        ghost.classList.remove("is-snapped");
      }
      this.callbacks.onDragStateChange?.(this.active.payload, best);
    }
  }

  private cleanup(): void {
    if (!this.active) return;
    for (const candidate of this.active.candidates) {
      candidate.element.classList.remove("drop-eligible", "drop-snapped");
      candidate.element.removeAttribute("data-snap-preview");
    }
    this.active.ghost?.remove();
    document.body.classList.remove("is-block-dragging");
    this.active = null;
    this.callbacks.onDragStateChange?.(null, null);
  }

  private handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && this.active) {
      event.preventDefault();
      this.cancel();
    }
  };

  private handleWindowBlur = () => {
    if (this.active) this.cancel();
  };
}
