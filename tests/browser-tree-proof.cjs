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
   await page.locator('.live-tree .proof-goal[data-target-id="root"]').waitFor();
  };
  const item = id => page.locator(`.method-item[data-method-id="${id}"]`);
  const target = id => page.locator(`.proof-goal[data-target-id="${id}"]`);
  const installed = id => page.locator(`.proof-method[data-method-for="${id}"]`);
  const line = id => page.locator(`.proof-link[data-line-for="${id}"]`);
  const color = locator => locator.evaluate(el => getComputedStyle(el).backgroundColor);

  const pointerDrag = async (source, dest) => {
   const s = await source.boundingBox();
   const d = await dest.boundingBox();
   await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
   await page.mouse.down();
   await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2, { steps: 10 });
   await page.mouse.up();
  };

  const setArity = async (container, count) => {
   const stepper = container.locator('.arity-stepper');
   const current = Number(await stepper.getAttribute('data-arity'));
   if (count > current) await stepper.locator('.arity-btn').last().click();
   else if (count < current) await stepper.locator('.arity-btn').first().click();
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

  // Invalid drop snaps back without mutating proof
  const beforeInvalid = submissions.length;
  const applyBox0 = await item('apply').boundingBox();
  await page.mouse.move(applyBox0.x + 20, applyBox0.y + 20);
  await page.mouse.down();
  await page.mouse.move(applyBox0.x + 20, applyBox0.y + 220, { steps: 6 });
  await page.mouse.up();
  assert.equal(submissions.length, beforeInvalid);
  assert.equal(await page.locator('.proof-method').count(), 0);

  const before = submissions.length;
  await dropMethod('exact', 'root', 2);
  assert.equal(await target('root').locator('.method-slot').count(), 0);
  assert.equal(await color(installed('root')), 'rgb(220, 234, 255)');
  const goalBox = await target('root').boundingBox(), methodBox = await installed('root').boundingBox();
  assert.ok(methodBox.x > goalBox.x + goalBox.width);
  await dropTerm('h', 'root', 0);
  assert.equal(submissions.length, before);
  await dropTerm('hp', 'root', 1);
  await feedback.filter({ hasText: '所有目标已解决' }).waitFor();
  assert.equal(await page.locator('.proof-stub').count(), 0);
  assert.equal(await color(installed('root').locator('.method-slot').first()), 'rgb(228, 218, 250)');
  assert.equal(submissions.at(-1).methodId, 'exact');
  assert.deepEqual(submissions.at(-1).arguments, ['h', 'hp']);
  await page.getByRole('button', { name: '图鉴册', exact: true }).click();
  await page.getByRole('button', { name: 'Type', exact: true }).click();
  assert.equal(await page.locator('.atlas-entry').count(), 2);
  await page.getByRole('button', { name: '方法册', exact: true }).click();
  assert.match(await feedback.innerText(), /所有目标已解决/);
  await page.screenshot({ path: out + '/exact-two.png', fullPage: true });

  // Editing the accepted step invalidates that step and switches arity
  await setArity(installed('root'), 1);
  await feedback.filter({ hasText: 'Lean 检查未通过' }).waitFor();
  assert.equal(await page.locator('.proof-goal').count(), 1);
  assert.doesNotMatch(await feedback.innerText(), /所有目标已解决/);
  assert.equal(await page.locator('.proof-stub').count(), 1);

  // Two-step proof: apply h -> P -> exact hp (also test zoom/pan before drop)
  await page.getByRole('button', { name: '放大画布' }).click();
  await dropMethod('apply', 'root', 1);
  await dropTerm('h', 'root', 0);
  await target('goal_1').waitFor();
  assert.equal(await target('goal_1').locator('.goal-expression').innerText(), 'P');
  const left = await target('root').boundingBox(), right = await target('goal_1').boundingBox();
  assert.ok(right.x > left.x);
  assert.equal(await page.locator('.proof-stub').count(), 1);
  assert.equal(await color(target('goal_1')), 'rgb(253, 231, 174)');
  await page.screenshot({ path: out + '/apply-subgoal.png', fullPage: true });
  await dropMethod('exact', 'goal_1', 1);
  await dropTerm('hp', 'goal_1', 0);
  await feedback.filter({ hasText: '所有目标已解决' }).waitFor();
  assert.equal(submissions.at(-1).steps[0].methodId, 'apply');
  assert.equal(await page.locator('.proof-stub').count(), 0);
  await page.screenshot({ path: out + '/apply-exact-complete.png', fullPage: true });

  // Undo & Redo
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  assert.equal(await page.locator('.completion-card').isVisible(), false);
  assert.equal(await installed('goal_1').locator('.method-slot.is-empty').count(), 1);
  await page.getByRole('button', { name: '重做', exact: true }).click();
  await page.locator('.completion-card').waitFor();

  // Replacing upstream ancestor triggers confirmation and removes stale child
  await dropMethod('apply', 'root', 2);
  await page.getByRole('button', { name: '确认修改', exact: true }).click();
  assert.equal(await page.locator('.proof-goal').count(), 1);
  await dropTerm('h', 'root', 0);
  await dropTerm('hp', 'root', 1);
  await feedback.filter({ hasText: '所有目标已解决' }).waitFor();

  // Wrong terms + repair
  await open();
  await dropMethod('exact', 'root', 2);
  await dropTerm('hp', 'root', 0);
  await dropTerm('h', 'root', 1);
  await feedback.filter({ hasText: 'Lean 检查未通过' }).waitFor();
  assert.equal(await page.locator('.proof-goal').count(), 1);
  await dropTerm('h', 'root', 0);
  await page.locator('.live-proof-board[aria-busy="false"]').waitFor();
  await dropTerm('hp', 'root', 1);
  await feedback.filter({ hasText: '所有目标已解决' }).waitFor();

  await page.getByRole('button', { name: '收起方法册' }).click();
  assert.match(await feedback.innerText(), /所有目标已解决/);
  await page.getByRole('button', { name: '展开方法册' }).click();
  const catalog = await (await page.request.get('http://127.0.0.1:8000/api/chapters')).json();
  assert.deepEqual(catalog.completedLevelIds, ['level_01']);
  assert.deepEqual(errors, []);
  console.log('Real Lean browser proof passed: pointer drag, zoom drop, undo/redo, upstream confirm, exact h hp, apply h -> exact hp, apply h hp, wrong terms repair. Screenshots: ' + out);
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
