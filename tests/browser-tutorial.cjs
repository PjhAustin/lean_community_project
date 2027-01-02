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
   await page.locator('.node-circle[data-level-id="level_01_1"]').click();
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
  await page.locator('.tutorial[data-page="2"]').waitFor();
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
  const quiz = page.locator('.tutorial-quiz');
  const cards = quiz.locator('.quiz-card');
  await cards.nth(2).waitFor();
  await page.evaluate(() => window.addEventListener('error', event => {
   if (event.message.includes('ResizeObserver')) window.quizResizeError = event.message;
  }));
  assert.equal(await cards.count(), 3);
  assert.equal(await quiz.getByText(/上一题|下一题/).count(), 0);
  assert.equal(await quiz.locator('.quiz-feedback:visible').count(), 0);
  const cases = [
   ['没有', '有', 'type', 'Type 2'],
   ['是', '不是', 'term_p', '3 > 5'],
   ['Nat', 'Prop', 'term_a', 'a = 3'],
  ];
  // Answer out of order. Changing an answer must not advance the count.
  for (const index of [2, 0, 1]) {
   const [wrong, correct, review, fragment] = cases[index];
   const question = cards.nth(index);
   const answer = label => question.getByRole('button', { name: label, exact: true });
   const feedback = question.locator('.quiz-feedback');
   assert.ok(await next().isDisabled());
   await answer(wrong).click();
   assert.equal(await answer(wrong).getAttribute('data-state'), 'wrong');
   assert.doesNotMatch(await feedback.innerText(), /回答正确|回答错误|正确答案是/);
   const explanation = feedback.locator('.markdown');
   assert.ok(await explanation.isHidden());
   assert.ok(await answer('回看讲解').isVisible());
   assert.equal(await answer('展开解析').getAttribute('aria-expanded'), 'false');
   await answer('展开解析').click();
   assert.ok(await explanation.isVisible());
   assert.equal(await answer('收起解析').getAttribute('aria-expanded'), 'true');
   assert.ok((await explanation.innerText()).includes(fragment));
   await answer('回看讲解').click();
   const target = page.locator('.review-target');
   assert.equal(await card(review).getAttribute('data-revealed'), 'true');
   const expected = {
     type: '每一个对象都有自己的类型',
     term_p: '左边的项就是这个命题的证明',
     term_a: '是一个命题',
   };
   assert.equal(await target.locator('mark strong').textContent(), expected[review]);
   if (review === 'type') {
     assert.equal(await target.locator('mark').textContent(), '在 Lean 中，每一个对象都有自己的类型。');
   } else {
     assert.ok((await target.locator('mark').textContent()).includes(review === 'term_p' ? 'hp : 1 + 1 = 2' : 'a = 3'));
   }
   assert.equal(await page.locator('.tutorial-card.review-target').count(), 0);
   assert.ok(await target.evaluate(el => {
     const box = el.getBoundingClientRect();
     return box.top >= document.querySelector('.tutorial-review-bar').getBoundingClientRect().bottom &&
       box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth;
   }));
   await page.getByRole('button', { name:'返回答题' }).click();
   assert.equal(await answer(wrong).getAttribute('aria-pressed'), 'true');
   assert.equal(await answer(wrong).getAttribute('data-state'), 'wrong');
   assert.doesNotMatch(await feedback.innerText(), /回答正确|回答错误|正确答案是/);
   assert.equal(await answer('回看讲解').evaluate(el => el === document.activeElement), true);
   assert.ok(await question.evaluate(el => {
    const box = el.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight;
   }));
   await answer(correct).click();
   assert.equal(await answer(correct).getAttribute('data-state'), 'correct');
   assert.doesNotMatch(await feedback.innerText(), /回答正确|回答错误|正确答案是/);
   assert.ok((await feedback.innerText()).includes(fragment));
   await answer('收起解析').click();
   assert.ok(await explanation.isHidden());
   assert.ok(await answer('展开解析').isVisible());
  }
  await cards.first().getByRole('button', {name: '展开解析'}).click();
  assert.equal(await quiz.locator('.quiz-feedback .markdown:visible').count(), 1);
  assert.equal(await quiz.locator('.quiz-feedback:visible').count(), 3);
  assert.equal(await quiz.locator('.quiz-choice[aria-pressed=true][data-state=correct]').count(), 3);
  assert.ok(await next().isEnabled());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({width: 1440, height: 1000});
  await next().click();
  await card('proposition_p').waitFor();
  assert.match(await page.locator('.tutorial-title').innerText(), /引入命题/);
  assert.equal(await card('proof_h').count(), 0);
  assert.equal(await edges().count(), 1);
  assert.ok(await next().isDisabled());
  await flip('proposition_p');
  await next().click();
  await card('proof_h').waitFor();
  assert.equal(await edges().count(), 2);
  assert.ok(await next().isDisabled());
  assert.equal(await card('proposition_p').innerText(), 'P : Prop');
  await flip('proof_h');
  assert.match(await card('proof_h').locator('.tutorial-back').innerText(), /h : P[\s\S]*P 的一个证明/);
  assert.equal(await page.locator('.tutorial-quiz, .live-tree').count(), 0);
  await next().click();
  await card('hypothesis').waitFor();
  assert.match(await page.locator('.tutorial-title').innerText(), /已知条件/);
  assert.equal(await card('goal').count(), 0);
  assert.ok(await next().isDisabled());
  await flip('hypothesis');
  assert.equal(await card('hypothesis').locator('.tutorial-back .tutorial-card-name').innerText(), 'h : P');
  await next().click();
  await card('goal').waitFor();
  assert.match(await page.locator('.tutorial-title').innerText(), /证明目标/);
  assert.equal(await card('hypothesis').innerText(), 'h : P');
  assert.ok(await next().isDisabled());
  await flip('goal');
  assert.equal(await card('goal').locator('.tutorial-back .tutorial-card-name').innerText(), '⊢ P');
  await next().click();
  const guide = page.locator('.proof-guide');
  await guide.waitFor();
  for (const [i, expected] of ['现在，让我们开始第一次证明！', 'P : Prop', 'h : P', '证明目标'].entries()) {
   assert.equal(await guide.getAttribute('data-step'), String(i + 1));
   assert.ok((await guide.innerText()).includes(expected));
   await guide.getByRole('button', {name: '下一步'}).click();
  }
  assert.equal(await guide.getAttribute('data-step'), '5');
  assert.equal(await guide.getByRole('button').count(), 0);
  assert.ok((await guide.innerText()).includes('exact'));
  const method = id => page.locator(`.method-item[data-method-id="${id}"]`);
  await method('exact').waitFor();
  assert.equal(await page.locator('.method-item').count(), 2);
  assert.equal(await method('exact').locator('.method-stepper-host').count(), 0);
  await method('exact').dragTo(page.locator('.proof-link[data-line-for="root"]'));
  await page.locator('.method-slot.is-empty').waitFor();
  assert.equal(await page.locator('.method-slot').count(), 1);
  assert.equal(await guide.getAttribute('data-step'), '6');
  assert.equal(await guide.getByRole('button').count(), 0);
  assert.ok((await guide.innerText()).includes('h : P'));
  await method('h').dragTo(page.locator('.method-slot.is-empty'));
  await page.locator('.completion-title').waitFor();
  await guide.waitFor({state: 'detached'});
  assert.match(await page.locator('.completion-note').innerText(), /第一次证明/);
  assert.match(await page.locator('.completion-sub').innerText(), /共 1 步/);
  await page.screenshot({ path: out + '/exact.png', fullPage: true });
  const codeRequests = [];
  page.on('request', req => { if (req.url().endsWith('/code/check')) codeRequests.push(req); });
  await page.getByRole('button', {name: '进入第 1.4.1 关'}).click();
  await page.locator('.proof-guide[data-kind="code"]').waitFor();
  assert.equal(await method('h').count(), 0);
  assert.match(await page.locator('.reference-tree-pane .pane-title').innerText(), /前置关卡证明树/);
  assert.match(await guide.innerText(), /代码/);
  await guide.getByRole('button', {name: '下一步'}).click();
  assert.equal(await guide.getAttribute('data-step'), '2');
  assert.equal(await guide.getByRole('button').count(), 0);
  await method('exact').click();
  assert.equal(await guide.getAttribute('data-step'), '3');
  assert.match(await guide.innerText(), /exact h/);
  assert.equal(await page.locator('#proof-code').inputValue(), '');
  await guide.getByRole('button', {name: '开始编写'}).click();
  await guide.waitFor({state:'detached'});
  await page.locator('#proof-code').fill('exact h');
  assert.equal(codeRequests.length, 0);
  await page.getByRole('button', {name:'提交检查'}).click();
  await page.locator('.info-summary.is-success').waitFor();
  assert.equal(codeRequests.length, 1);
  await page.getByRole('button', { name: '返回关卡树' }).click();
  await page.locator('.tree-node-completed [data-level-id="level_01_4"]').waitFor();
  await page.locator('.tree-node-completed [data-level-id="level_01_4_1"]').waitFor();
  await page.locator('.tree-node-completed [data-level-id="level_01_2"]').waitFor();
  await page.locator('.tree-node-completed [data-level-id="level_01_3"]').waitFor();
  assert.equal(await page.locator('.node-circle').count(), 5);
  // On re-entry, finish with just the keyboard and check the unsolved reset state.
  await page.locator('[data-level-id="level_01_4"]').click();
  await page.getByRole('button', { name: '进入关卡', exact: true }).click();
  await guide.waitFor();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Enter');
  assert.equal(await guide.getAttribute('data-step'), '5');
  await page.keyboard.press('Enter');
  assert.equal(await guide.getAttribute('data-step'), '6');
  await page.keyboard.press('Enter');
  await guide.waitFor({state: 'detached'});
  await page.getByRole('button', {name: '重新挑战'}).click();
  await page.locator('.proof-link.proof-stub[data-line-for="root"]').waitFor();
  assert.equal(await page.locator('.proof-method').count(), 0);
  assert.equal(await guide.count(), 0);
  assert.equal(await page.locator('.method-item[data-method-id="exact"] .arity-stepper').count(), 0);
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
  // Exercise four-choice layouts separately from the real two- and three-choice questions.
  const layouts = await page.evaluate(async () => {
   const {quizView} = await import('/assets/components/tutorial-quiz.js');
   const controller = new AbortController();
   const sample = quizView(['短', '较长的选项示例', '这是一个需要单独一行显示的很长的选项'].map(label => ({
    prompt: '选项布局', choices: ['A', 'B', label, 'D'], answer: 'A', explanation: '测试解析',
   })), () => {}, undefined, controller.signal);
   document.body.append(sample);
   const rows = async width => {
    sample.style.width = width + 'px';
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return Array.from(sample.querySelectorAll('.quiz-choices'), group => {
     if (group.scrollWidth > group.clientWidth + 1) throw Error('Choice overflow');
     return new Set(Array.from(group.children, item => item.offsetTop)).size;
    });
   };
   const result = [await rows(610), await rows(260), await rows(610)];
   controller.abort();
   sample.remove();
   return result;
  });
  assert.deepEqual(layouts, [[1, 2, 4], [2, 4, 4], [1, 2, 4]]);
  assert.equal(await page.evaluate(() => window.quizResizeError), undefined);
  assert.equal(checks.length, 0);
  assert.deepEqual(errors, []);
  console.log('Tutorial passed: exact two-page sequence, locked cards/buttons, type-directed arrows, inherited colors, text/examples, keyboard, mobile, re-entry, 1.2 proposition and proof, 1.3 hypotheses and goal, 1.4 single-step exact proof. Screenshots: ' + out);
 } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
