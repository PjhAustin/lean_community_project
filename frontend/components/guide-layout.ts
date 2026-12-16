export interface GuideRect { x: number; y: number; right: number; bottom: number }

/** Search the free vertical intervals beside each highlighted object. Prefer a
 * full-height panel near the first object, then the largest scrollable space. */
export function placeGuide(width: number, height: number, panelWidth: number, panelHeight: number, areas: GuideRect[]): {left: number; top: number; maxHeight: number} {
  const margin = 12;
  const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
  const anchor = areas[0];
  const preferredX = anchor ? anchor.right + 20 : (width-panelWidth)/2;
  const preferredY = anchor ? anchor.y : (height-panelHeight)/2;
  const maxLeft = width - panelWidth - margin;
  const candidates = [preferredX, margin, maxLeft, ...areas.flatMap(r => [r.x-panelWidth-margin, r.right+margin])];
  let best = {left: margin, top: margin, maxHeight: 0};
  let bestCost = Infinity;
  for (const x of candidates) {
    const left = clamp(x, margin, maxLeft);
    const intervals = areas.filter(r => left < r.right+margin && left+panelWidth > r.x-margin).sort((a,b) => a.y-b.y);
    let start = margin;
    const consider = (end: number) => {
      if (end <= start) return;
      const available = end-start;
      const shown = Math.min(panelHeight, available);
      const top = clamp(preferredY, start, end-shown);
      const cost = (panelHeight-shown)*(width+height) + Math.hypot(left-preferredX, top-preferredY);
      if (cost < bestCost) {
        bestCost = cost;
        best = {left, top, maxHeight: available};
      }
    };
    for (const area of intervals) {
      consider(area.y-margin);
      start = Math.max(start, area.bottom+margin);
    }
    consider(height-margin);
  }
  if (best.maxHeight >= Math.min(80, panelHeight)) return best;
  // Overlapping full-height targets can leave no completely clear interval.
  // Keep the action at the centre of each target reachable in that case.
  if (areas.some(area => area.bottom > area.y)) {
    const fallback = placeGuide(width, height, panelWidth, panelHeight, areas.map(area => {
      const middle = (area.y + area.bottom) / 2;
      return {...area, y: middle, bottom: middle};
    }));
    if (fallback.maxHeight > best.maxHeight) return fallback;
  }
  if (best.maxHeight > 0) return best;
  return {left: margin, top: margin, maxHeight: Math.max(1, height - 2 * margin)};
}
