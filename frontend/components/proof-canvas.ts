export function setupProofCanvas(
  canvasViewport: HTMLElement, canvasTransform: HTMLElement, board: HTMLElement,
  zoomLabel: HTMLElement, isDragging: () => boolean, signal?: AbortSignal,
) {
  let panX = 0;
  let panY = 0;
  let zoom = 1;
  let autoFit = true;
  const applyCanvasTransform = () => {
    canvasTransform.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    canvasViewport.dataset.zoom = zoom.toFixed(2);
    canvasViewport.dataset.pan = `${Math.round(panX)},${Math.round(panY)}`;
  };
  applyCanvasTransform();

  const setZoom = (next: number, focalClientX?: number, focalClientY?: number) => {
    autoFit = false;
    const clamped = Math.max(0.5, Math.min(1.8, Math.round(next * 100) / 100));
    const rect = canvasViewport.getBoundingClientRect();
    const rx = focalClientX === undefined ? rect.width / 2 : focalClientX - rect.left;
    const ry = focalClientY === undefined ? rect.height / 2 : focalClientY - rect.top;
    const ratio = clamped / zoom;
    panX = rx - (rx - panX) * ratio;
    panY = ry - (ry - panY) * ratio;
    zoom = clamped;
    applyCanvasTransform();
  };

  const fitCanvas = () => {
    const vpW = canvasViewport.clientWidth;
    const vpH = canvasViewport.clientHeight;
    const contentW = board.scrollWidth || 220;
    const contentH = board.scrollHeight || 120;
    if (!vpW || !vpH) return;
    autoFit = true;
    zoom = Math.max(.55, Math.min(1, (vpW - 36) / contentW, (vpH - 36) / contentH));
    // When even the minimum zoom overflows, keep the working end in view.
    panX = Math.min((vpW - contentW * zoom) / 2, vpW - contentW * zoom - 12);
    panY = (vpH - contentH * zoom) / 2;
    applyCanvasTransform();
  };
  const observer = new ResizeObserver(() => {
    if (autoFit && board.isConnected) fitCanvas();
  });
  observer.observe(canvasViewport);
  observer.observe(board);
  signal?.addEventListener("abort", () => observer.disconnect(), {once: true});

  const scrollGoalIntoViewIfNeeded = (goalId: string) => {
    const el = board.querySelector<HTMLElement>(`.proof-goal[data-target-id="${CSS.escape(goalId)}"]`);
    if (!el || autoFit) return;
    const vpRect = canvasViewport.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const margin = 24;
    let dx = 0;
    let dy = 0;
    const line = el.nextElementSibling;
    const method = line?.nextElementSibling;
    const end = method?.classList.contains("installed-method") ? method : line;
    const right = end?.getBoundingClientRect().right ?? elRect.right;
    if (right > vpRect.right - margin) dx = vpRect.right - margin - right;
    else if (elRect.left < vpRect.left + margin) dx = (vpRect.left + margin) - elRect.left;
    if (elRect.bottom > vpRect.bottom - margin) dy = (vpRect.bottom - margin) - elRect.bottom;
    else if (elRect.top < vpRect.top + margin) dy = (vpRect.top + margin) - elRect.top;
    if (dx !== 0 || dy !== 0) {
      panX += dx;
      panY += dy;
      applyCanvasTransform();
    }
  };

  // Canvas pointer pan (blank area or Space+drag)
  let panDrag: { pointerId: number; startX: number; startY: number; originPanX: number; originPanY: number } | null = null;
  canvasViewport.addEventListener("pointerdown", event => {
    if (event.button !== 0 || isDragging()) return;
    const target = event.target as HTMLElement;
    const isInteractive = Boolean(target.closest(".proof-goal, .proof-method, .proof-link[data-line-for], button, select"));
    if (isInteractive && !canvasViewport.classList.contains("is-space-pan")) return;
    event.preventDefault();
    canvasViewport.focus({ preventScroll: true });
    panDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originPanX: panX, originPanY: panY };
    canvasViewport.classList.add("is-panning");
    try { canvasViewport.setPointerCapture(event.pointerId); } catch {}
  });
  canvasViewport.addEventListener("pointermove", event => {
    if (!panDrag || event.pointerId !== panDrag.pointerId) return;
    autoFit = false;
    panX = panDrag.originPanX + (event.clientX - panDrag.startX);
    panY = panDrag.originPanY + (event.clientY - panDrag.startY);
    applyCanvasTransform();
  });
  const endPan = (event: PointerEvent) => {
    if (!panDrag || event.pointerId !== panDrag.pointerId) return;
    if (canvasViewport.hasPointerCapture(event.pointerId)) {
      try { canvasViewport.releasePointerCapture(event.pointerId); } catch {}
    }
    panDrag = null;
    canvasViewport.classList.remove("is-panning");
  };
  canvasViewport.addEventListener("pointerup", endPan);
  canvasViewport.addEventListener("pointercancel", endPan);

  canvasViewport.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      setZoom(zoom + (event.deltaY < 0 ? 0.08 : -0.08), event.clientX, event.clientY);
    } else if (Math.abs(event.deltaX) > 0 || !autoFit) {
      event.preventDefault();
      autoFit = false;
      panX -= event.deltaX;
      panY -= event.deltaY;
      applyCanvasTransform();
    }
  }, { passive: false });

  return { fitCanvas, scrollGoalIntoViewIfNeeded, zoomBy: (delta: number) => setZoom(zoom + delta) };
}
