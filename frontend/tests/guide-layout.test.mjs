import test from 'node:test';
import assert from 'node:assert/strict';
import {placeGuide} from '../dist/components/guide-layout.js';
import {setupProofCanvas} from '../dist/components/proof-canvas.js';

const cases = [
  ['proof source and destination', 1440, 880, [{x:12,y:165,right:235,bottom:220},{x:698,y:328,right:969,bottom:505}]],
  ['examples, verified block and editor', 1100, 670, [{x:12,y:218,right:216,bottom:308},{x:310,y:405,right:460,bottom:520},{x:652,y:305,right:901,bottom:578}]],
  ['narrow touch screen', 375, 720, [{x:6,y:182,right:115,bottom:242},{x:151,y:382,right:353,bottom:486}]],
  ['short viewport', 750, 380, [{x:10,y:20,right:153,bottom:123},{x:294,y:178,right:588,bottom:315}]],
  ['target against right edge', 980, 580, [{x:780,y:0,right:980,bottom:580}]],
];
for (const [name,width,height,areas] of cases) {
  test('guide stays clear of ' + name, () => {
    const w = Math.min(360,width-32);
    const {left,top,maxHeight} = placeGuide(width,height,w,212,areas);
    const bottom = top + Math.min(maxHeight,212);
    assert.ok(left >= 0 && top >= 0 && left+w <= width && bottom <= height);
    assert.ok(maxHeight >= 80);
    for (const r of areas) {
      assert.ok(left+w <= r.x || left >= r.right || bottom <= r.y || top >= r.bottom);
    }
  });
}

test('automatic fit follows a growing tree, preserves manual zoom and cleans up', t => {
  let resize, disconnected = false;
  globalThis.ResizeObserver = class {
    constructor(fn) { resize = fn; }
    observe() {}
    disconnect() { disconnected = true; }
  };
  t.after(() => { delete globalThis.ResizeObserver; });
  const viewport = Object.assign(new EventTarget(), {dataset:{},clientWidth:860,clientHeight:360,
    getBoundingClientRect: () => ({width:860,height:360})});
  const board = {scrollWidth:176,scrollHeight:76,isConnected:true};
  const controller = new AbortController();
  const api = setupProofCanvas(viewport, {style:{}}, board, {}, () => false, controller.signal);
  resize();
  assert.equal(viewport.dataset.pan, '342,142');
  board.scrollWidth = 960;
  resize();
  assert.equal(viewport.dataset.zoom, '0.86');
  api.zoomBy(.12);
  const manual = viewport.dataset.zoom;
  viewport.clientWidth = 600;
  resize();
  assert.equal(viewport.dataset.zoom, manual);
  api.fitCanvas();
  assert.equal(viewport.dataset.zoom, '0.59');
  controller.abort();
  assert.ok(disconnected);
});

test('when there is no clear strip the guide leaves both drop centres usable', () => {
  const targets = [{x:0,y:0,right:120,bottom:190}, {x:135,y:165,right:320,bottom:340}];
  const panel = placeGuide(320, 340, 288, 188, targets);
  const bottom = panel.top + Math.min(panel.maxHeight, 188);
  assert.ok(panel.maxHeight >= 80 && panel.top >= 12 && bottom <= 328);
  for (const target of targets) {
    const middle = (target.y + target.bottom) / 2;
    assert.ok(middle < panel.top || middle > bottom);
  }
});
