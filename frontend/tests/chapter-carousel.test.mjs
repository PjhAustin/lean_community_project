import test from 'node:test';
import assert from 'node:assert/strict';
import {enableChapterCarousel} from '../dist/components/chapter-carousel.js';

test('arrow keys keep the focused chapter in sync with the centred card', t => {
  let resize;
  const stubs = {
    ResizeObserver: class { constructor(fn) { resize = fn; } observe() {} },
    getComputedStyle: () => ({width: '300px'}),
    matchMedia: () => ({matches: true}),
    cancelAnimationFrame: () => {},
  };
  for (const [key, value] of Object.entries(stubs)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value, configurable: true});
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  let focused;
  const handlers = {};
  const strip = {
    dataset: {}, isConnected: true, clientWidth: 500, scrollWidth: 1140, scrollLeft: 0,
    getBoundingClientRect: () => ({left: 0}),
    addEventListener: (type, fn) => { handlers[type] = fn; },
  };
  const cards = [0, 1, 2].map(index => ({
    style: {}, dataset: {}, setAttribute() {}, removeAttribute() {},
    getBoundingClientRect: () => ({left: 100 + 320 * index - strip.scrollLeft, width: 300}),
    focus() { focused = this; handlers.focusin({target: this}); },
  }));
  enableChapterCarousel(strip, cards);
  resize();
  focused = strip;
  const key = key => handlers.keydown({key, target: focused, preventDefault() {}});
  for (const [command, index] of [['ArrowRight', 1], ['End', 2], ['ArrowRight', 2], ['ArrowLeft', 1], ['Home', 0]]) {
    key(command);
    assert.equal(focused, cards[index]);
    assert.equal(strip.dataset.centerIndex, String(index));
    assert.equal(strip.scrollLeft, 320 * index);
  }
});
