export function setupProofCanvas(
  canvasViewport: HTMLElement, canvasTransform: HTMLElement, board: HTMLElement,
  zoomLabel: HTMLElement, isDragging: () => boolean,
) {
  let panX = 0;
  let panY = 0;
  let zoom = 1;
  // Canvas Pan & Zoom
  const applyCanvasTransform = () => {
    canvasTransform.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    canvasViewport.dataset.zoom = zoom.toFixed(2);
    canvasViewport.dataset.pan = `${Math.round(panX)},${Math.round(panY)}`;
  };
  applyCanvasTransform();

  const setZoom = (next: number, focalClientX?: number, focalClientY?: number) => {
    const clamped = Math.max(0.5, Math.min(1.8, Math.round(next * 100) / 100));
    if (focalClientX !== undefined && focalClientY !== undefined) {
      const rect = canvasViewport.getBoundingClientRect();
      const rx = focalClientX - rect.left;
      const ry = focalClientY - rect.top;
      const ratio = clamped / zoom;
      panX = rx - (rx - panX) * ratio;
      panY = ry - (ry - panY) * ratio;
    }
    zoom = clamped;
    applyCanvasTransform();
  };

  const fitCanvas = () => {
    const vpW = canvasViewport.clientWidth;
    const vpH = canvasViewport.clientHeight;
    const contentW = board.scrollWidth || 220;
    const contentH = board.scrollHeight || 120;
    if (!vpW || !vpH) return;
    if (contentW <= vpW - 24 && contentH <= vpH - 24) {
      zoom = 1;
      panX = 0;
      panY = 0;
    } else {
      const scaleX = (vpW - 32) / Math.max(contentW, 1);
      const scaleY = (vpH - 32) / Math.max(contentH, 1);
      zoom = Math.max(0.55, Math.min(1, Math.min(scaleX, scaleY)));
      panX = 8;
      panY = Math.max(0, (vpH - contentH * zoom) / 2 - 12);
    }
    applyCanvasTransform();
  };

  const scrollGoalIntoViewIfNeeded = (goalId: string) => {
    const el = board.querySelector<HTMLElement>(`.proof-goal[data-target-id="${CSS.escape(goalId)}"]`);
    if (!el) return;
    const vpRect = canvasViewport.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const margin = 36;
    let dx = 0;
    let dy = 0;
    if (elRect.right > vpRect.right - margin) dx = (vpRect.right - margin) - elRect.right;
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
    } else if (Math.abs(event.deltaX) > 0 || zoom !== 1 || panX !== 0 || panY !== 0) {
      event.preventDefault();
      panX -= event.deltaX;
      panY -= event.deltaY;
      applyCanvasTransform();
    }
  }, { passive: false });

  return { fitCanvas, scrollGoalIntoViewIfNeeded, zoomBy: (delta: number) => setZoom(zoom + delta) };
}
