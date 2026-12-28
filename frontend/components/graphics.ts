// Shared stroke language for controls and the chapter plates.
const ns = "http://www.w3.org/2000/svg";
function svgElement<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const node = document.createElementNS(ns, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
}

const paths = {
  back: "M20 12H4m7-7-7 7 7 7",
  forward: "M4 12h16m-7-7 7 7-7 7",
  reset: "M4 4v6h6M4 10a8.3 8.3 0 1 1 .4 5",
  undo: "M10 5 4 11l6 6M4 11h10q6 0 6 7",
  redo: "m14 5 6 6-6 6m6-6H10q-6 0-6 7",
  fit: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  info: "M5 7l5 5-5 5m8 0h6M2 3h20v18H2Z",
  lock: "M5 10h14v11H5zm3 0V7a4 4 0 1 1 8 0v3m-4 4v3",
  check: "m4 12 5 5L20 6",
  layers: "M2 8 12 3l10 5-10 5L2 8Zm0 5 10 5 10-5M2 17l10 5 10-5",
  edit: "m4 16 12-12 4 4L8 20l-5 1 1-5Zm9-9 4 4",
  tree: "M2 9h6v6H2zm14-6h6v6h-6zm0 12h6v6h-6zM8 12h4m4-6h-4v12h4",
  close: "m6 6 12 12M6 18 18 6",
  more: "m9 5 7 7-7 7",
};
export function icon(name: keyof typeof paths) {
  const svg = svgElement("svg", {viewBox:"0 0 24 24", class:"icon", "aria-hidden":"true", fill:"none",
    stroke:"currentColor", "stroke-width":1.8, "stroke-linejoin":"round", "stroke-linecap":"round"});
  svg.append(svgElement("path", {d: paths[name]}));
  return svg;
}

export function brandMark() {
  const svg = svgElement("svg", {viewBox:"0 0 36 36", class:"brand-mark", "aria-hidden":"true"});
  svg.append(svgElement("path", {d:"M2 4h8v21h18v7H2Z",fill:"currentColor"}),
    svgElement("path", {d:"M15 4h7v9h12v7H15Z",fill:"var(--accent)"}));
  return svg;
}

// Open contours sit behind the proof and leave the chapter metadata clear.
const backdropArcs: Record<string, string> = {
  basics: "M-10 112 C62 3 190 -24 280 58 M280 242 C370 324 498 297 570 188",
  chapter_02: "M-10 105 C62 105 100 264 280 264 S498 105 570 105",
  chapter_03: "M-10 161 C165 161 155 30 350 30 M210 270 C405 270 395 139 570 139",
  chapter_04: "M-10 206 C65 206 77 42 180 42 S277 258 380 258 S495 94 570 94",
  chapter_05: "M-10 148 C130 148 166 175 215 277 M570 148 C430 148 394 175 345 277",
  chapter_06: "M189 46 C42 106 42 194 189 254 M371 46 C518 106 518 194 371 254",
  chapter_07: "M-10 194 C92 311 225 296 280 150 S468 -11 570 106",
  chapter_08: "M-10 150 C186 150 199 35 359 35 M-10 150 C186 150 199 265 359 265",
  chapter_09: "M87 26 C-17 184 153 150 280 150 S577 116 473 274",
};

/** Each plate draws the relation itself. The accent marks a meaningful point on it. */
export function chapterPlate(id: string) {
  const svg = svgElement("svg", {viewBox:"0 0 560 300", class:"chapter-art", "aria-hidden":"true",
    fill:"none", "stroke-linecap":"round", "stroke-linejoin":"round"});
  const ink = "currentColor", spot = "var(--spot)";
  function line(d: string, width = 2.6, opacity = 1, stroke = ink) {
    svg.append(svgElement("path", {d, stroke, "stroke-width":width, opacity}));
  }
  function dot(cx: number, cy: number, r = 9, fill = spot) {
    svg.append(svgElement("circle", {cx, cy, r, fill}));
  }
  function label(value: string, x: number, y: number, size = 62) {
    const text = svgElement("text", {x, y:y+size*.32, "text-anchor":"middle", fill:ink,
      "font-family":"Georgia, Times New Roman, serif", "font-size":size,
      "font-style": value === "apply h" ? "normal" : "italic"});
    text.textContent = value;
    svg.append(text);
  }
  // A few fine contours follow the principal stroke.
  function sweep(path: (offset: number) => string) {
    for (let i = 4; i >= 0; i--) line(path(i), i ? 1.6 : 3, 1-i*.17);
  }

  const arc = backdropArcs[id];
  if (arc) {
    for (const offset of [0, 13, 26]) {
      svg.append(svgElement("path", {d:arc, stroke:ink, "stroke-width":1.6,
        opacity:0.24-offset*0.005, transform:`translate(0 ${offset}) scale(1 ${1-offset/150})`}));
    }
  }

  switch (id) {
    case "basics":
      // The colon between a proof and its proposition.
      for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
          svg.append(svgElement("ellipse", {cx:280+side*(85+i*9), cy:150,
            rx:66+i*9, ry:72+i*9, stroke:ink, "stroke-width":i ? 1.6 : 3, opacity:1-i*.17}));
        }
      }
      label("h", 195, 150, 76);
      label("P", 365, 150, 76);
      dot(280, 134); dot(280, 166, 9, ink);
      break;
    case "chapter_02":
      // Applying h : P → Q reduces goal Q to subgoal P.
      label("P", 130, 150); label("Q", 430, 150);
      label("apply h", 280, 101, 36);
      sweep(i => `M390 150 C325 ${150+26*i} 235 ${150+26*i} 170 150`);
      line("M193 128 L170 150 193 172", 4);
      dot(390, 150);
      break;
    case "chapter_03":
      // The implication shaft is the centre line of the ribbon.
      label("P", 121, 195); label("Q", 437, 98);
      sweep(i => `M163 195 C270 ${195+24*i} 290 ${98-24*i} 397 98`);
      line("M373 77 L397 98 373 119", 4);
      dot(163, 195);
      break;
    case "chapter_04":
      // The same angle opens in opposite directions.
      sweep(i => `M${101+13*i} 220 L180 ${80+17*i} ${259-13*i} 220
        M${301+13*i} 80 L380 ${220-17*i} ${459-13*i} 80`);
      dot(180, 80); dot(380, 220, 7, ink);
      break;
    case "chapter_05":
      label("P", 118, 97); label("¬P", 429, 97, 54);
      sweep(i => `M154 97 Q${280-24*i} 97 280 158 Q${280+24*i} 97 374 97`);
      line("M280 158 V232 M232 232 H328", 5);
      dot(280, 158);
      break;
    case "chapter_06":
      label("P", 130, 150); label("Q", 430, 150);
      for (const side of [-1, 1]) {
        const y = 150+side*30;
        sweep(i => `M${280+side*132} ${y} C${280+side*76} ${y+side*(48+16*i)} ${280-side*76} ${y+side*(48+16*i)} ${280-side*132} ${y}`);
      }
      line("M385 118 L412 120 405 94 M175 182 L148 180 155 206", 4);
      dot(280, 84); dot(280, 216, 6, ink);
      break;
    case "chapter_07":
      // All points on the left, one witness on the right.
      line("M114 66 L186 223 258 66 M153 151 H219 M319 76 H424 V218 H319 M319 147 H424", 5);
      for (const x of [153,175,197,219]) dot(x,151,6);
      dot(361,147,10);
      break;
    case "chapter_08":
      sweep(i => `M119 150 C250 150 ${220+34*i} 70 363 70 M119 150 C250 150 ${220+34*i} 230 363 230`);
      dot(119, 150, 12);
      label("P", 407, 70); label("¬P", 416, 230, 54);
      break;
    case "chapter_09":
      // Follow P and Q through the exchange, leaving a gap at the crossing.
      label("P", 158, 62, 50); label("Q", 402, 62, 50);
      label("Q", 158, 234, 50); label("P", 402, 234, 50);
      line("M259 75 L280 42 301 75 M259 249 L280 216 301 249", 4);
      sweep(i => `M402 100 C${323+22*i} 100 ${237-22*i} 200 158 200`);
      line("M158 100 C237 100 323 200 402 200", 16, 1, "var(--paper)");
      sweep(i => `M158 100 C${237-22*i} 100 ${323+22*i} 200 402 200`);
      dot(280,150);
      break;
    default:
      line("M120 150 H440"); dot(280,150);
  }
  return svg;
}
