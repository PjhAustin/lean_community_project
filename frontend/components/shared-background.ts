/** Homepage ambient scene, paused and hidden on the chapter map and lessons. */
export function sharedBackground(host: HTMLElement): { mount(container: HTMLElement | null): void } {
  const scene = document.createElement("div");
  scene.className = "shared-background";
  scene.setAttribute("aria-hidden", "true");
  scene.hidden = true;
  const canvas = document.createElement("canvas");
  scene.append(canvas);
  host.before(scene);
  const context = canvas.getContext("2d");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let visible = false, frame = 0, previous = 0, elapsed = 0;
  let width = 0, height = 0;
  // Generate once: navigation keeps the same curves and animation phase.
  const waves = Array.from({length: 3}, (_, i) => ({
    phase: i * Math.PI * 2 / 3 + Math.random() * .45,
    secondaryPhase: Math.random() * Math.PI * 2,
    frequency: .8 + Math.random() * .45,
    secondaryFrequency: 1.5 + Math.random() * .55,
    amplitude: .7 + Math.random() * .3,
    speed: .00015 + Math.random() * .00007,
    offset: (i - 1) * .025,
  }));

  const draw = () => {
    if (!context || !width || !height) return;
    context.clearRect(0, 0, width, height);
    const amplitude = Math.min(100, height * .13);
    const gold = context.createLinearGradient(0, 0, width, 0);
    gold.addColorStop(0, "rgba(184, 147, 70, .12)");
    gold.addColorStop(.18, "rgba(184, 147, 70, .34)");
    gold.addColorStop(.82, "rgba(184, 147, 70, .34)");
    gold.addColorStop(1, "rgba(184, 147, 70, .12)");
    context.strokeStyle = gold;
    context.lineWidth = 1.15;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.shadowColor = "rgba(220, 187, 111, .12)";
    context.shadowBlur = 4;
    for (const wave of waves) {
      const time = elapsed * wave.speed;
      context.beginPath();
      for (let x = -6; x <= width + 6; x += 6) {
        const u = x / width * Math.PI * 2;
        const y = height * (.5 + wave.offset) + amplitude * wave.amplitude * (
          .72 * Math.sin(u * wave.frequency - time + wave.phase)
          + .28 * Math.cos(u * wave.secondaryFrequency + time * .65 + wave.secondaryPhase)
        );
        if (x === -6) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.stroke();
    }
  };
  const resize = () => {
    width = scene.clientWidth; height = scene.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw();
  };
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    if (now - previous < 1000 / 30) return;
    elapsed += Math.min(64, now - previous);
    previous = now;
    draw();
  };
  const sync = () => {
    cancelAnimationFrame(frame);
    if (!visible || document.hidden || !context) return;
    draw();
    if (!reducedMotion.matches) {
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
  window.addEventListener("resize", () => { if (visible) resize(); });
  document.addEventListener("visibilitychange", sync);
  reducedMotion.addEventListener("change", sync);
  return { mount(container) {
    visible = container !== null;
    if (container) container.prepend(scene);
    else host.before(scene);
    scene.hidden = !visible;
    if (visible) resize();
    sync();
  }};
}
