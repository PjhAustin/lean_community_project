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

/** Parametric line drawings, scaled in the same coordinate system as their construction lines. */
export function chapterPlate(index: number) {
  const svg = svgElement("svg", {viewBox:"0 0 560 300", class:"chapter-art", "aria-hidden":"true", fill:"none"});
  const axes = svgElement("g", {stroke:"currentColor","stroke-width":1,opacity:0.48});
  axes.append(svgElement("path", {d:"M54 150H506M280 18V282","stroke-dasharray":"3 5"}),
    svgElement("circle", {cx:280,cy:150,r:124,"stroke-dasharray":"2 5"}));
  for (const x of [68,492]) for (const y of [47,253]) {
    axes.append(svgElement("path", {d:`M${x-5} ${y}h10m-5 -5v10`}));
  }
  const ink = svgElement("g", {stroke:"currentColor","stroke-width":1.45,transform:"translate(280 150) rotate(-20)"});
  for (let i = 0; i < 52; i++) {
    const t = i / 51;
    if (index === 0) {
      // A twisted stack of elliptical sections.
      ink.append(svgElement("ellipse", {cx: (t-.5)*190, cy: -24*Math.sin(t*2*Math.PI),
        rx:58,ry:98, transform:`rotate(${(t-.5)*78} ${(t-.5)*190} 0)`}));
    } else if (index === 1) {
      ink.append(svgElement("path", {d:`M-164 ${-68+t*138}C-40 ${-200+t*420} 40 ${198-t*420} 164 ${75-t*148}`}));
    } else if (index === 3) {
      // A ring of radial sections, foreshortened along the vertical axis.
      const angle = 2 * Math.PI * i / 52;
      const cx = 112*Math.cos(angle), cy = 65*Math.sin(angle);
      ink.append(svgElement("ellipse", {cx, cy,
        rx:42, ry:32, transform:`rotate(${360*i/52} ${cx} ${cy})`}));
    } else if (index === 4) {
      // A folding wave with two crests.
      const y = 108*t - 54;
      ink.append(svgElement("path", {d:`M-162 ${y} C-105 ${y-178} -62 ${128-y} 0 ${-y} S105 ${y+178} 162 ${y}`}));
    } else if (index === 5) {
      // Nested, turning frames.
      const w = 148-117*t, h = 84-66*t;
      ink.append(svgElement("rect", {x:-w,y:-h,width:2*w,height:2*h,rx:16-11*t,
        transform:`rotate(${10+115*t})`}));
    } else if (index === 6) {
      // Two lobes meet at the origin.
      const w = 128+78*t, h = 262-164*t;
      ink.append(svgElement("path", {d:`M0 0 C${w} ${-h} ${w} ${h} 0 0 C${-w} ${-h} ${-w} ${h} 0 0Z`}));
    } else if (index === 7) {
      // A fan of planes twisted about a shared spine.
      const a = Math.PI*t;
      const x = 145*Math.cos(a), y = 44*Math.sin(a);
      ink.append(svgElement("path", {d:`M${-x} ${-72-y} L${x} ${-72+y} ${x} ${72+y} ${-x} ${72-y}Z`}));
    } else if (index === 8) {
      // Three interlaced petals.
      const angle = 2*Math.PI*i/52;
      ink.append(svgElement("ellipse", {cx:44*Math.cos(3*angle), cy:44*Math.sin(3*angle),
        rx:90, ry:34, transform:`rotate(${-360*i/52})`}));
    } else {
      ink.append(svgElement("ellipse", {cx:0,cy:0,rx:138,ry:40+t*48,transform:`rotate(${t*110-55})`}));
    }
  }
  svg.append(axes, ink, svgElement("circle",{cx:415,cy:68,r:17,fill:"var(--spot)"}),
    svgElement("circle",{cx:134,cy:223,r:6,fill:"currentColor"}));
  return svg;
}
