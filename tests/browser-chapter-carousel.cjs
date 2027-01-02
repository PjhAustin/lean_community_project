const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createRequire } = require('node:module');
const { chromium } = createRequire(path.join(path.resolve(process.argv[2]), 'tools.cjs'))('playwright');
(async () => {
 const browser = await chromium.launch({channel: 'chrome', headless: true});
 const out = '/private/tmp/lean-logic-carousel';
 await fs.mkdir(out, {recursive: true});
 try {
  const page = await browser.newPage({viewport: {width: 1280, height: 900}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const settled = async (page, index) => page.waitForFunction(index => {
   const strip = document.querySelector('.chapter-strip');
   const card = strip?.querySelectorAll('.chapter-card')[index];
   if (!strip || !card || strip.dataset.settling !== 'false') return false;
   const a = strip.getBoundingClientRect(), b = card.getBoundingClientRect();
   return Math.abs(b.x + b.width / 2 - a.x - a.width / 2) < 1;
  }, index);
  const scale = locator => locator.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a);
  await page.goto('http://127.0.0.1:8000');
  const strip = page.locator('.chapter-strip');
  const cards = page.locator('.chapter-card');
  await settled(page, 0);
  assert.ok(await scale(cards.nth(0)) > await scale(cards.nth(1)));
  await page.screenshot({path: out + '/first.png', fullPage: true});
  await strip.hover();
  await page.mouse.wheel(600, 0);
  await settled(page, 1);
  assert.ok(await scale(cards.nth(1)) > await scale(cards.nth(0)));
  assert.ok(await scale(cards.nth(1)) > await scale(cards.nth(2)));
  await page.screenshot({path: out + '/centered-second.png', fullPage: true});

  const clickVisibleCard = async index => {
   const point = await cards.nth(index).evaluate(el => {
    const r=el.getBoundingClientRect();
    return {x:(Math.max(0,r.left)+Math.min(innerWidth,r.right))/2,y:r.top+r.height*.65};
   });
   await page.mouse.click(point.x,point.y);
  };
  await clickVisibleCard(0);
  await settled(page,0);
  assert.equal(await page.locator('.chapter-page').count(),1,'side card click centres it without entering');
  await clickVisibleCard(1);
  await settled(page,1);
  assert.equal(await page.locator('.chapter-page').count(),1,'centring requires a second click to enter');

  let box = await cards.nth(1).boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(640, y);
  await page.mouse.down();
  await page.mouse.move(150, y, {steps: 15});
  await page.mouse.up();
  await settled(page, 2);
  assert.equal(await page.locator('.chapter-page').count(), 1, 'drag must not open a chapter');
  const plates = await cards.evaluateAll(items => items.map(card => card.querySelector('.chapter-art').outerHTML));
  assert.equal(new Set(plates).size, 9);
  await strip.focus();
  await page.keyboard.press('End');
  await settled(page, 8);
  await page.mouse.move(640, y);
  await page.mouse.down();
  await page.mouse.move(340, y, {steps: 10});
  const endEdge = Number(await strip.getAttribute('data-edge-offset'));
  assert.ok(endEdge < 0 && Math.abs(endEdge) < 100, 'end rubber band must be small and resisted');
  await page.screenshot({path: out + '/end-resistance.png', fullPage: true});
  await page.mouse.up();
  await settled(page, 8);
  assert.equal(Number(await strip.getAttribute('data-edge-offset')), 0);

  await strip.focus();
  await page.keyboard.press('Home');
  await settled(page, 0);
  await page.mouse.move(640, y);
  await page.mouse.down();
  await page.mouse.move(880, y, {steps: 10});
  const startEdge = Number(await strip.getAttribute('data-edge-offset'));
  assert.ok(startEdge > 0 && startEdge < 100, 'start rubber band must be small and resisted');
  await page.mouse.up();
  await settled(page, 0);
  await page.keyboard.press('ArrowRight');
  await settled(page, 1);
  await page.setViewportSize({width: 375, height: 812});
  await settled(page, 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({path: out + '/mobile-centered.png', fullPage: true});
  await cards.nth(1).click();
  await page.locator('.chapter-tree').waitFor();
  assert.match(await page.locator('h1').innerText(), /使用已有条件/);
  assert.equal(await page.locator('.node-circle').count(), 2);
  for (const id of ['level_02_1', 'level_02_2']) {
    assert.equal(await page.locator(`.node-circle[data-level-id="${id}"]`).isVisible(), true);
  }
  assert.equal(await page.locator('.map-canvas-controls').isVisible(), true);
  await page.getByRole('button',{name:'返回章节',exact:true}).click();
  await settled(page,1);
  assert.equal(await cards.nth(1).getAttribute('data-centered'),'true');
  assert.equal(await page.locator('.chapter-position .current').evaluate(el=>Array.from(el.parentElement.children).indexOf(el)),1);
  await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-screen-motion'));
  await page.screenshot({path:out+'/returned-second.png',fullPage:true});
  assert.deepEqual(errors, []);

  const context = await browser.newContext({viewport: {width: 375, height: 812}, hasTouch: true, isMobile: true});
  const touch = await context.newPage();
  await touch.goto('http://127.0.0.1:8000');
  await settled(touch, 0);
  box = await touch.locator('.chapter-card').first().boundingBox();
  const touchY = Math.min(700, box.y + box.height / 2);
  const cdp = await context.newCDPSession(touch);
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: 300, y: touchY}]});
  for (let i = 1; i <= 15; i++) await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: 300 - i * 16, y: touchY}]});
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await settled(touch, 1);
  assert.equal(await touch.locator('.chapter-page').count(), 1);
  await context.close();

  const reduced = await browser.newPage({viewport: {width: 1280, height: 900}, reducedMotion: 'reduce'});
  await reduced.goto('http://127.0.0.1:8000');
  await settled(reduced, 0);
  await reduced.locator('.chapter-strip').focus();
  await reduced.keyboard.press('End');
  await settled(reduced, 8);
  console.log('Passed: side-card click only centres, centred click enters, return restores chapter 2, centered enlargement, wheel and drag snap, resisted first/last edges with return, no accidental clicks, keyboard, responsive alignment, real touch swipe, reduced motion. Screenshots: ' + out);
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
