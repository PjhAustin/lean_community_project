const assert = require('node:assert/strict');
const {createRequire} = require('node:module');
const path = require('node:path');
const {chromium} = createRequire(path.join(path.resolve(process.argv[2]), 'tools.cjs'))('playwright');
(async () => {
 const channel = process.argv[3] || 'chrome';
 const browser = await chromium.launch({channel, headless: true});
 try {
  const page = await browser.newPage({viewport: {width: 1440, height: 900}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
   window.ambientFrames = 0;
   const clear = CanvasRenderingContext2D.prototype.clearRect;
   CanvasRenderingContext2D.prototype.clearRect = function(...args) {
    if (this.canvas.closest('.shared-background')) window.ambientFrames++;
    return clear.apply(this, args);
   };
   const start = document.startViewTransition.bind(document);
   document.startViewTransition = fn => {
    const transition = start(fn);
    window.slide = transition;
    window.slideAnimations = undefined;
    transition.ready.then(() => {
     window.slideAnimations = document.getAnimations().filter(a => a.animationName?.startsWith('chapter-'));
     window.slideAnimations.forEach(a => { a.pause(); a.currentTime = 180; });
    }).catch(() => {});
    return transition;
   };
  });
  await page.goto('http://127.0.0.1:8000');
  await page.waitForFunction(() => document.querySelector('.chapter-strip')?.dataset.settling === 'false');
  await page.evaluate(() => { window.savedScene = document.querySelector('.shared-background'); window.savedCanvas = window.savedScene.querySelector('canvas'); });
  await page.waitForFunction(() => window.ambientFrames > 5);
  await page.screenshot({path: `/private/tmp/lean-background-home-${channel}.png`});
  for (const [selector, motion] of [['.chapter-card', 'down'], ['.header-chapter-back', 'up'], ['.chapter-card', 'down']]) {
   await page.locator(selector).first().click();
   await page.waitForFunction(m => document.documentElement.dataset.screenMotion === m && window.slideAnimations?.length === 2, motion);
   await page.evaluate(() => window.slide.ready);
   const state = await page.evaluate(() => {
    const matrix = pseudo => new DOMMatrixReadOnly(getComputedStyle(document.documentElement, pseudo).transform);
    const content = matrix('::view-transition-group(navigation-content)');
    const old = matrix('::view-transition-old(navigation-content)');
    const header = matrix('::view-transition-group(stationary-header)');
    return {same: window.savedScene === document.querySelector('.shared-background') && window.savedCanvas === window.savedScene.querySelector('canvas'), backgroundName: getComputedStyle(window.savedScene).viewTransitionName, contentY: content.m42, headerY: header.m42, oldY: old.m42, frames: window.ambientFrames};
   });
   assert.equal(state.same, true);
   assert.equal(state.backgroundName, "none");
   assert.equal(state.contentY, 68); assert.equal(state.headerY, 0);
   assert.ok(motion === 'down' ? state.oldY < 0 : state.oldY > 0);
   if (motion === 'up') {
    assert.equal(await page.locator('.navigation-screen > .shared-background').isVisible(), true);
    await page.waitForFunction(n => window.ambientFrames > n + 3, state.frames);
   } else {
    assert.equal(await page.locator('.shared-background').isHidden(), true);
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.ambientFrames), state.frames);
    assert.equal(await page.locator('.tree-viewport').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
   }
   await page.screenshot({path: `/private/tmp/lean-background-mid-${motion}-${channel}.png`});
   await page.evaluate(() => window.slideAnimations.forEach(a => a.finish()));
   await page.evaluate(() => window.slide.finished);
   assert.equal(await page.locator('.shared-background').count(), 1);
  }
  await page.screenshot({path: `/private/tmp/lean-background-map-${channel}.png`});
  await page.locator('.tree-node-completed .node-circle').click();
  await page.getByRole('button', {name: '进入关卡', exact: true}).click();
  await page.locator('.tutorial').waitFor();
  assert.equal(await page.locator('.shared-background').isHidden(), true);
  const frames = await page.evaluate(() => window.ambientFrames);
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.ambientFrames), frames);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.getByRole('button', {name: '返回关卡树', exact: true}).click();
  await page.locator('.tree-viewport').waitFor();
  await page.setViewportSize({width: 390, height: 844});
  await page.getByRole('button', {name: '返回章节', exact: true}).click();
  await page.locator('.chapter-page').waitFor();
  assert.equal(await page.locator('.shared-background').isVisible(), true);
  const staticFrames = await page.evaluate(() => window.ambientFrames);
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.ambientFrames), staticFrames);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({path: `/private/tmp/lean-background-mobile-${channel}.png`});
  assert.deepEqual(errors, []);
  console.log(`${channel}: gold background captured with homepage content, fixed header, both slide directions, homepage-only animation, mobile and reduced motion passed.`);
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
