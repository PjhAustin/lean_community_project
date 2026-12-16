const {readProofIntroduction} = require('./browser-helpers.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createRequire } = require('node:module');
const { chromium } = createRequire(path.join(path.resolve(process.argv[2]), 'tools.cjs'))('playwright');
(async () => {
 const browser = await chromium.launch({ channel: 'chrome', headless: true });
 const out = '/private/tmp/lean-logic-proof';
 await fs.mkdir(out, { recursive: true });
 try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [], submissions = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => { if (req.url().endsWith('/tree/apply')) submissions.push(req.postDataJSON()); });
  const open = async () => {
   await page.goto('http://127.0.0.1:8000');
   await page.locator('.chapter-card').first().click();
   await page.locator('.node-circle[data-level-id="level_02"]').click();
   await page.getByRole('button', { name: '进入关卡', exact: true }).click();
   await readProofIntroduction(page);
   await page.locator('.live-tree .proof-goal[data-target-id="root"]').waitFor();
  };
  const item = id => page.locator(`.method-item[data-method-id="${id}"]`);
  const target = id => page.locator(`.proof-goal[data-target-id="${id}"]`);
  const installed = id => page.locator(`.proof-method[data-method-for="${id}"]`);
  const line = id => page.locator(`.proof-link[data-line-for="${id}"]`);
  const color = locator => locator.evaluate(el => getComputedStyle(el).backgroundColor);

  const pointerDrag = async (source, dest) => {
   // Drag the label, avoiding the arity controls inside a method block.
   const label = source.locator('code').first();
   const s = await (await label.count() ? label : source).boundingBox();
   const d = await dest.boundingBox();
   await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
   await page.mouse.down();
   await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2, { steps: 10 });
   await page.mouse.up();
  };

  const setArity = async (container, count) => {
   const stepper = container.locator('.arity-stepper');
   // Let the existing post-drag click suppression expire before changing arity.
   const current = Number(await stepper.getAttribute('data-arity'));
   if (count > current) await stepper.locator('.arity-btn').last().click({delay: 300});
   else if (count < current) await stepper.locator('.arity-btn').first().click({delay: 300});
   assert.equal(Number(await container.locator('.arity-stepper').getAttribute('data-arity')), count);
  };

  const dropMethod = async (method, id, count) => {
   await setArity(item(method), count);
   await pointerDrag(item(method), line(id));
  };
  const dropTerm = async (term, id, index) => {
   await pointerDrag(item(term), installed(id).locator('.method-slot').nth(index));
  };
  const feedback = page.locator('.live-tree .exercise-feedback');

  await open();
  assert.equal(await page.getByRole('button', { name: '方法册', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await page.locator('.method-item code').allTextContents(), ['apply', 'exact', 'h', 'hp']);
  assert.equal(await target('root').locator('.goal-expression').innerText(), 'Q');
  assert.equal(await page.locator('.proof-stub').count(), 1);
  assert.equal(await color(target('root')), 'rgb(253, 231, 174)');
  assert.equal(await color(item('apply')), 'rgb(220, 234, 255)');
  assert.equal(await color(item('exact')), 'rgb(220, 234, 255)');
  assert.equal(await color(item('h')), 'rgb(228, 218, 250)');

  // Tutorial prefix is immutable through mouse, drag, shortcuts, undo and reset.
  assert.equal(await installed('root').getAttribute('data-locked'), 'true');
  assert.equal(await target('goal_1').locator('.goal-expression').innerText(), 'P');
  assert.equal(await page.getByRole('button',{name:'撤销',exact:true}).isDisabled(),true);
  for (const button of await installed('root').locator('button').all()) assert.equal(await button.isDisabled(),true);
  const guidedRequests=submissions.length;
  await dropMethod('exact','root',2);
  await dropTerm('hp','root',0);
  await installed('root').click();
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  assert.equal(submissions.length,guidedRequests);
  assert.equal(await installed('root').locator('.slot-term-label').innerText(),'h');
  assert.equal(await page.locator('.upstream-confirm-bar').isVisible(),false);
  assert.equal(await installed('root').locator('.arity-value').innerText(),'1 个空位');
  await page.getByRole('button',{name:'重置',exact:true}).click();
  assert.equal(await target('goal_1').locator('.goal-expression').innerText(),'P');
  assert.equal(await installed('root').getAttribute('data-locked'),'true');
  assert.equal(await page.getByRole('button',{name:'撤销',exact:true}).isDisabled(),true);
  await page.screenshot({path:out+'/locked-baseline.png',fullPage:true});

  // Continue at P; the guided h cannot be dragged out into the new method.
  await page.getByRole('button',{name:'放大画布'}).click();
  await dropMethod('exact','goal_1',1);
  assert.equal(await installed('goal_1').getAttribute('data-locked'),'false');
  assert.equal(await installed('goal_1').locator('.node-remove-btn').isEnabled(),true);
  await pointerDrag(installed('root').locator('.method-slot'), installed('goal_1').locator('.method-slot'));
  assert.equal(submissions.length,guidedRequests);
  assert.equal(await installed('goal_1').locator('.method-slot.is-empty').count(),1);
  assert.equal(await installed('root').locator('.slot-term-label').innerText(),'h');

  // Wrong proof term is checked by real Lean and can be repaired by the player.
  await dropTerm('h','goal_1',0);
  await feedback.filter({hasText:'Lean 检查未通过'}).waitFor();
  assert.equal(await target('goal_1').locator('.goal-expression').innerText(),'P');
  await dropTerm('hp','goal_1',0);
  await feedback.filter({hasText:'所有目标已解决'}).waitFor();
  assert.equal(submissions.at(-1).steps[0].methodId,'apply');
  assert.deepEqual(submissions.at(-1).steps[0].arguments,['h']);
  assert.equal(await page.locator('.proof-stub').count(),0);
  const info = page.getByRole('button', {name:'Lean Info', exact:true});
  await info.click();
  assert.match(await page.locator('.tree-drawer').innerText(), /无剩余目标/);
  assert.doesNotMatch(await page.locator('.tree-drawer').innerText(), /apply h|exact hp/);
  await info.click();
  await page.screenshot({path:out+'/apply-exact-complete.png',fullPage:true});

  // Undo all later work stops at P; redo can restore the completed proof.
  const undo=page.getByRole('button',{name:'撤销',exact:true});
  const redo=page.getByRole('button',{name:'重做',exact:true});
  while(await undo.isEnabled()) await undo.click();
  assert.equal(await page.locator('.proof-method').count(),1);
  assert.equal(await installed('root').getAttribute('data-locked'),'true');
  assert.equal(await target('goal_1').locator('.goal-expression').innerText(),'P');
  await page.keyboard.press('Control+z');
  assert.equal(await page.locator('.proof-method').count(),1);
  while(await redo.isEnabled()) {
   await redo.click();
   await page.locator('.live-proof-board[aria-busy="false"]').waitFor();
  }
  await page.locator('.completion-card').waitFor();
  await page.getByRole('button',{name:'重新挑战',exact:true}).click();
  assert.equal(await installed('root').getAttribute('data-locked'),'true');
  assert.equal(await target('goal_1').locator('.goal-expression').innerText(),'P');
  assert.equal(await page.locator('.proof-method').count(),1);

  // Other valid continuations of P and book browsing remain available.
  await dropMethod('apply','goal_1',1);
  await dropTerm('hp','goal_1',0);
  await feedback.filter({hasText:'所有目标已解决'}).waitFor();
  await page.getByRole('button',{name:'图鉴册',exact:true}).click();
  await page.getByRole('button',{name:'Type',exact:true}).click();
  assert.equal(await page.locator('.atlas-entry').count(),2);
  await page.getByRole('button',{name:'方法册',exact:true}).click();

  await page.getByRole('button', { name: '收起方法册' }).click();
  assert.match(await feedback.innerText(), /所有目标已解决/);
  await page.getByRole('button', { name: '展开方法册' }).click();
  const catalog = await (await page.request.get('http://127.0.0.1:8000/api/chapters')).json();
  assert.deepEqual(catalog.completedLevelIds, ['level_01']);
  assert.deepEqual(errors, []);
  console.log('Real Lean browser proof passed: locked tutorial prefix, rejected replacement/slot drag/Delete, undo floor and reset checkpoint, editable P continuation, zoom drop, undo/redo, exact hp and apply hp, wrong term repair. Screenshots: ' + out);
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
