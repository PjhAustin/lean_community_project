const {readProofIntroduction} = require('./browser-helpers.cjs');
// Real app/DOM, no successful Lean responses are substituted.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createRequire } = require('node:module');
const { chromium } = createRequire(path.join(path.resolve(process.argv[2]), 'tools.cjs'))('playwright');
(async () => {
 const browser = await chromium.launch({ channel: 'chrome', headless: true });
 const out = '/private/tmp/lean-logic-tutorial';
 await fs.mkdir(out, { recursive: true });
 try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const palette = await (await page.request.get('http://127.0.0.1:8000/api/colors')).json();
  const rgb = hex => 'rgb(' + hex.slice(1).match(/../g).map(value => parseInt(value, 16)).join(', ') + ')';
  const errors = [], checks = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => { if (req.url().endsWith('/api/check')) checks.push(req); });
  const enter = async () => {
   await page.goto('http://127.0.0.1:8000');
   await page.locator('.chapter-card').first().click();
   await page.locator('.node-circle[data-level-id="level_01"]').click();
   await page.getByRole('button', { name: '进入关卡', exact: true }).click();
   await page.locator('.tutorial').waitFor();
  };
  const card = id => page.locator(`.tutorial-card[data-card-id="${id}"]`);
  const next = () => page.locator('.tutorial-next');
  const edges = () => page.locator('.tutorial-edges > path[data-from]');
  const faceColor = id => card(id).locator('.tutorial-front').evaluate(el => getComputedStyle(el).backgroundColor);
  const flip = async id => {
   assert.equal(await card(id).isEnabled(), true);
   await card(id).click();
   assert.equal(await card(id).getAttribute('data-revealed'), 'true');
   assert.equal(await card(id).locator('.tutorial-back').getAttribute('aria-hidden'), 'false');
   assert.equal(await card(id).locator('.tutorial-front').getAttribute('aria-hidden'), 'true');
  };
  await enter();
  assert.match(await page.locator('.tutorial-title').innerText(), /（1\/2）认识类型 · Type/);
  assert.equal(await card('term_a').count(), 0);
  assert.equal(await card('term_p').count(), 0);
  assert.equal(await card('nat').isDisabled(), true);
  assert.equal(await card('prop').isDisabled(), true);
  assert.equal(await next().isDisabled(), true);
  assert.equal(await faceColor('type'), rgb(palette.typeColors.type));
  assert.equal(await faceColor('nat'), rgb(palette.typeColors.nat));
  assert.equal(await faceColor('prop'), rgb(palette.typeColors.prop));
  assert.deepEqual(await edges().evaluateAll(items => items.map(el => [el.dataset.from, el.dataset.to])),
   [['type', 'universe'], ['nat', 'type'], ['prop', 'type']]);
  await page.waitForFunction(() => [...document.querySelectorAll('.tutorial-edges > path')].every(el => el.getAttribute('d')));
  // Arrow ends are above their starts, and their tips target the actual type boxes.
  assert.equal(await edges().evaluateAll(items => items.every(el => {
   const start = el.getPointAtLength(0), end = el.getPointAtLength(el.getTotalLength());
   return end.y < start.y && el.getAttribute('marker-end');
  })), true);
  await page.screenshot({path: out + '/types-locked.png', fullPage: true, animations: 'disabled'});
  await flip('type');
  assert.equal(await card('prop').isDisabled(), true);
  assert.equal(await next().isDisabled(), true);
  await flip('nat');
  assert.equal(await next().isDisabled(), true);
  await flip('prop');
  assert.equal(await next().isEnabled(), true);
  assert.match(await card('type').locator('.tutorial-back').innerText(), /Type 0/);
  await page.screenshot({path: out + '/types-revealed.png', fullPage: true, animations: 'disabled'});
  await next().click();
  assert.match(await page.locator('.tutorial-title').innerText(), /（2\/2）认识项 · Term/);
  assert.equal(await card('type').getAttribute('class'), 'tutorial-card tutorial-card-static');
  assert.equal(await edges().count(), 5);
  assert.equal(await card('term_a').getAttribute('data-revealed'), 'false');
  assert.equal(await card('term_p').isDisabled(), true);
  assert.equal(await next().isDisabled(), true);
  const natColor = await card('nat').evaluate(el => getComputedStyle(el).backgroundColor);
  const propColor = await card('prop').evaluate(el => getComputedStyle(el).backgroundColor);
  assert.equal(await faceColor('term_a'), natColor);
  assert.equal(await faceColor('term_p'), propColor);
  assert.equal(await card('term_a').locator('.tutorial-front').evaluate(el => getComputedStyle(el).borderStyle), 'dashed');
  await page.screenshot({path: out + '/terms-locked.png', fullPage: true, animations: 'disabled'});
  await flip('term_a');
  assert.equal(await next().isDisabled(), true);
  await flip('term_p');
  assert.equal(await next().isEnabled(), true);
  assert.match(await card('term_a').locator('.tutorial-back').innerText(), /a : Nat[\s\S]*0、1、2、3、……[\s\S]*并不知道它的具体数值/);
  assert.match(await card('term_p').locator('.tutorial-back').innerText(), /p : Prop[\s\S]*1 \+ 1 = 2、3 > 5、2 = 2。[\s\S]*也不知道它是否成立/);
  await page.screenshot({path: out + '/terms-revealed.png', fullPage: true, animations: 'disabled'});
  await page.setViewportSize({width: 375, height: 812});
  await page.getByRole('button', {name: '收起图鉴册'}).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await page.locator('.tutorial-diagram-viewport').evaluate(el => el.scrollWidth > el.clientWidth), true);
  await page.screenshot({path: out + '/terms-mobile.png', fullPage: true, animations: 'disabled'});
  await next().click();
  await readProofIntroduction(page);
  await page.locator('.live-tree .proof-goal[data-target-id="root"]').waitFor();
  assert.equal(await page.locator('.proof-goal[data-target-id="root"] .goal-expression').innerText(), 'Q');
  // Keyboard access and re-entry reset; no global completion is written.
  await page.setViewportSize({width: 1440, height: 1000});
  await enter();
  await card('type').focus();
  await page.keyboard.press('Enter');
  assert.equal(await card('type').getAttribute('data-revealed'), 'true');
  assert.equal(await next().isDisabled(), true);
  assert.equal(await card('nat').getAttribute('data-revealed'), 'false');
  await page.emulateMedia({reducedMotion: 'reduce'});
  assert.ok(await card('type').locator('.tutorial-card-inner').evaluate(el => parseFloat(getComputedStyle(el).transitionDuration) <= 0.001));
  assert.equal(checks.length, 0);
  assert.deepEqual(errors, []);
  console.log('Tutorial passed: exact two-page sequence, locked cards/buttons, type-directed arrows, inherited colors, text/examples, keyboard, mobile, re-entry, real next-level Q. Screenshots: ' + out);
 } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
