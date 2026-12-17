const HALF_DURATION = 100;
const SLIDE_DURATION = 500;
export type ViewMotion = "fade" | "down" | "up" | "left";
interface ScreenTransition {
  phase: "out" | "in";
  update: () => void;
  animation?: Animation;
  promise: Promise<void>;
  wasInert: boolean;
}
let current: ScreenTransition | undefined;
interface SlidingTransition {
  update: () => void;
  committed: boolean;
  transition?: ViewTransition;
  promise: Promise<void>;
}
let sliding: SlidingTransition | undefined;
const REGION_PROPERTIES = ["--page-slide-top", "--page-slide-right", "--page-slide-bottom", "--page-slide-left", "--page-slide-distance"];
function setSlideRegion(region?: HTMLElement): void {
  const style = document.documentElement.style;
  for (const name of REGION_PROPERTIES) style.removeProperty(name);
  if (!region) return;
  const r = region.getBoundingClientRect();
  const left = Math.max(0, r.left), right = Math.min(innerWidth, r.right);
  const headerBottom = document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0;
  const values = [Math.max(0, headerBottom, r.top), Math.max(0, innerWidth-right), Math.max(0, innerHeight-r.bottom), left, right-left];
  REGION_PROPERTIES.forEach((name, index) => style.setProperty(name, `${values[index]}px`));
}

function stopSliding(): void {
  const previous = sliding;
  sliding = undefined;
  previous?.transition?.skipTransition();
  document.documentElement.removeAttribute("data-screen-motion");
  setSlideRegion();
}

function slideScreens(update: () => void, motion: Exclude<ViewMotion, "fade">, region?: HTMLElement): Promise<void> {
  if (sliding && !sliding.committed) {
    sliding.update = update;
    document.documentElement.dataset.screenMotion = motion;
    setSlideRegion(region);
    return sliding.promise;
  }
  stopSliding();
  const state: SlidingTransition = {update, committed: false, promise: Promise.resolve()};
  sliding = state;
  document.documentElement.dataset.screenMotion = motion;
  setSlideRegion(region);
  state.transition = document.startViewTransition(() => {
    if (sliding !== state) return;
    state.committed = true;
    state.update();
  });
  // A newer destination may skip the snapshots; it still owns the final render.
  void state.transition.ready.catch(() => {});
  void state.transition.updateCallbackDone.catch(() => {});
  state.promise = state.transition.finished.finally(() => {
    if (sliding === state) {
      sliding = undefined;
      document.documentElement.removeAttribute("data-screen-motion");
      setSlideRegion();
    }
  });
  return state.promise;
}

/** Browse between chapters in 500ms, or replace contents between two 100ms fades. */
export function transitionView(update: () => void, motion: ViewMotion = "fade", region?: HTMLElement): Promise<void> {
  const host = document.querySelector<HTMLElement>("#app");
  if (!host || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    stopSliding();
    const previous = current;
    current = undefined;
    previous?.animation?.cancel();
    if (host && previous) host.inert = previous.wasInert;
    update();
    return Promise.resolve();
  }
  if (motion !== "fade" && typeof document.startViewTransition === "function") {
    const previous = current;
    current = undefined;
    previous?.animation?.cancel();
    if (previous) host.inert = previous.wasInert;
    return slideScreens(update, motion, region);
  }
  stopSliding();
  // Loading and rapidly requested destinations share the outgoing half.
  if (current?.phase === "out") {
    current.update = update;
    return current.promise;
  }
  const halfDuration = motion === "fade" || motion === "left" ? HALF_DURATION : SLIDE_DURATION / 2;
  const opacity = Number(getComputedStyle(host).opacity);
  const wasInert = current?.wasInert ?? host.inert;
  current?.animation?.cancel();
  const state: ScreenTransition = {phase: "out", update, wasInert, promise: Promise.resolve()};
  current = state;
  state.promise = (async () => {
    let outgoing: Animation | undefined;
    try {
      host.inert = true;
      outgoing = host.animate([{opacity}, {opacity: 0}], {
        duration: halfDuration, easing: "ease-in", fill: "forwards",
      });
      state.animation = outgoing;
      await outgoing.finished;
      if (current !== state) return;
      host.inert = state.wasInert;
      state.phase = "in";
      state.update();
      if (current !== state) return;
      state.animation = host.animate([{opacity: 0}, {opacity: 1}], {
        duration: halfDuration, easing: "ease-out",
      });
      outgoing.cancel();
      await state.animation.finished;
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
    } finally {
      outgoing?.cancel();
      if (current === state) {
        state.animation?.cancel();
        host.inert = state.wasInert;
        current = undefined;
      }
    }
  })();
  return state.promise;
}
