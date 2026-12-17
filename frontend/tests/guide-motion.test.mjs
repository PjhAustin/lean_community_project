import test from "node:test";
import assert from "node:assert/strict";
import {guideFrame, guideMotion} from "../dist/components/guide-motion.js";

const line = {x: 240, y: 44, right: 380, bottom: 68};
const next = {x: 240, y: 72, right: 425, bottom: 96};
const method = {x: 12, y: 360, right: 206, bottom: 400};

test("the spotlight follows nearby lines without overshooting", () => {
  const [middle] = guideFrame([line], [next], .4, 800, 600);
  assert.ok(middle.y > line.y && middle.y < next.y);
  assert.ok(middle.right > line.right && middle.right < next.right);
  assert.deepEqual(guideFrame([line], [next], 1, 800, 600), [next]);
});

test("distant highlights slide continuously and additional highlights enter at full size", () => {
  let previous = line;
  for (let i = 1; i <= 100; i++) {
    const [moving, added] = guideFrame([line], [method, next], i / 100, 800, 600);
    assert.ok(moving.x < previous.x && moving.y > previous.y);
    assert.ok(moving.right - moving.x >= line.right - line.x);
    assert.ok(moving.bottom - moving.y >= line.bottom - line.y);
    assert.equal(added.x, next.x);
    assert.ok(added.y <= next.y);
    assert.ok(Math.abs(added.bottom - added.y - (next.bottom - next.y)) < 1e-6);
    previous = moving;
  }
  assert.deepEqual(previous, method);
});

function setup(t) {
  const pending = new Map();
  let id = 0;
  globalThis.requestAnimationFrame = fn => { pending.set(++id, fn); return id; };
  globalThis.cancelAnimationFrame = key => pending.delete(key);
  globalThis.document = {createElementNS: () => ({
    setAttribute(key,value) {this[key] = value;}, getAttribute(key) {return this[key];},
  })};
  t.after(() => {
    delete globalThis.document;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  const paths = [];
  const reduced = {matches: false};
  const panel = {style: {opacity: ""}, offsetLeft: 445, offsetTop: 72};
  const spot = guideMotion({append: node => paths.push(node)}, panel, reduced);
  const tick = ms => {
    const callbacks = [...pending.values()];
    pending.clear();
    for (const callback of callbacks) callback(performance.now()+ms);
  };
  return {spot, panel, reduced, pending, tick, shade: paths[0], hit: paths[1]};
}

test("a second step interrupts motion but keeps the new target interactive", t => {
  const {spot, panel, pending, tick, shade, hit} = setup(t);
  spot.update(800, 600, [line]);
  const initial = shade.d;
  spot.update(800, 600, [next], {left:400, top:44});
  assert.notEqual(hit.d, initial);
  spot.update(800, 600, [next]); // observer callback with unchanged geometry
  tick(60);
  assert.match(panel.style.transform, /translate\(-/);
  assert.notEqual(shade.d, initial);
  assert.notEqual(shade.d, hit.d);
  const middle = shade.d;
  spot.update(800, 600, [method, next], {left:400, top:44});
  assert.equal(shade.d, middle);
  assert.equal(pending.size, 1);
  tick(300);
  assert.equal(panel.style.transform, "");
  assert.equal(panel.style.opacity, "");
  assert.equal(shade.d, hit.d);
  assert.equal(pending.size, 0);
});

test("a long move slides the panel the full distance without fading", t => {
  const {spot, panel, tick} = setup(t);
  spot.update(800, 600, [line]);
  spot.update(800, 600, [method], {left: 45, top: 272});
  assert.equal(panel.style.transform, "translate(-400px, 200px)");
  assert.equal(panel.style.opacity, "");
  tick(130);
  const [dx, dy] = panel.style.transform.match(/-?[0-9.]+/g).map(Number);
  assert.ok(dx < -170 && dx > -230 && dy > 85 && dy < 115);
  assert.equal(panel.style.opacity, "");
  tick(300);
  assert.equal(panel.style.transform, "");
});

test("reduced motion, resizing and teardown leave no queued animations", t => {
  const {spot, pending, reduced, shade, hit} = setup(t);
  reduced.matches = true;
  spot.update(800, 600, [line], {left:400, top:44});
  assert.equal(shade.d, hit.d);
  assert.equal(pending.size, 0);
  reduced.matches = false;
  spot.update(800, 600, [next], {left:400, top:44});
  spot.update(700, 500, [line]);
  assert.equal(pending.size, 0);
  assert.equal(shade.d, hit.d);
  spot.update(700, 500, [next], {left:400, top:44});
  spot.stop();
  assert.equal(pending.size, 0);
});

const branch = {x: 798, y: 371, right: 986, bottom: 459};
const slot = {x: 791, y: 355, right: 1051, bottom: 475};
const goal = {x: 984, y: 368, right: 1086, bottom: 458};
const apply = {x: 10, y: 161, right: 262, bottom: 231};
const h = {x: 10, y: 305, right: 262, bottom: 375};
const hp = {x: 550, y: 187, right: 634, bottom: 228};

for (const [step, before, after, previous, destination] of [
  [6, [apply, branch], [h, slot], {left: 282, top: 161}, {left: 282, top: 305}],
  [7, [h, slot], [hp, goal], {left: 282, top: 305}, {left: 654, top: 187}],
]) {
  test(`step ${step} keeps moving when the tree recenters after a drop`, t => {
    const {spot, panel, pending, tick, shade, hit} = setup(t);
    panel.offsetLeft = destination.left;
    panel.offsetTop = destination.top;
    spot.update(1512, 861, before);
    const initial = shade.d;
    // The new tree is initially measured with the previous canvas transform.
    const [source, target] = after;
    const shifted = dx => [source, {...target, x: target.x+dx, right: target.right+dx}];
    spot.update(1512, 861, shifted(120), previous);
    tick(16);
    const firstHit = hit.d;
    spot.update(1512, 861, shifted(-8));
    assert.notEqual(hit.d, firstHit);
    assert.equal(pending.size, 1);
    tick(95);
    assert.notEqual(shade.d, initial);
    assert.notEqual(shade.d, hit.d);
    assert.ok(panel.style.transform);
    spot.update(1512, 861, after);
    tick(180);
    assert.notEqual(shade.d, hit.d);
    tick(330);
    assert.equal(shade.d, hit.d);
    assert.equal(pending.size, 0);
    assert.equal(panel.style.transform, "");
    assert.equal(panel.style.opacity, "");
  });
}
