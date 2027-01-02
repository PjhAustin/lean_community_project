const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { chromium } = createRequire(path.join(path.resolve(process.argv[2]), 'tools.cjs'))('playwright');

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  try {
    const page = await browser.newPage({viewport: {width: 1320, height: 810}, reducedMotion: 'reduce'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.goto('http://127.0.0.1:8000');
    const chapter = page.locator('.chapter-card').nth(1);
    await chapter.click();
    await page.locator('.chapter-strip[data-settling="false"] .chapter-card[data-centered="true"][data-plate="chapter_02"]').waitFor();
    await chapter.click();
    await page.locator('.node-circle[data-level-id="level_02_1"]').click();
    await page.getByRole('button', {name: '进入关卡', exact: true}).click();
    const card = id => page.locator(`.tutorial-card[data-card-id="${id}"]`);
    const next = page.locator('.tutorial-next');
    const flip = async id => {
      await card(id).waitFor();
      assert.ok(await next.isDisabled());
      await card(id).click();
      assert.equal(await card(id).getAttribute('data-revealed'), 'true');
    };
    const capture = name => page.screenshot({path: `/private/tmp/lean-ch2-${name}.png`, fullPage: true, animations: 'disabled'});
    const conclusion = page.locator('.tutorial-conclusion');
    await card('p').waitFor();
    assert.doesNotMatch(await page.locator('.tutorial-prose').innerText(), /12 是 4 的倍数/);
    assert.ok(await conclusion.isHidden());
    await flip('p');
    assert.match(await card('p').locator('.tutorial-back').innerText(), /x 是 4 的倍数/);
    assert.ok(await conclusion.isHidden());
    await flip('q');
    await conclusion.waitFor();
    assert.match(await card('q').locator('.tutorial-back').innerText(), /x 是 2 的倍数/);
    assert.equal(await conclusion.innerText(), '很显然，如果 P 对一个 x 成立，那么 Q 也肯定对 x 成立。');
    const box = await card('q').boundingBox();
    assert.ok((await conclusion.boundingBox()).y >= box.y + box.height);
    await capture('multiples');
    await next.click();
    await card('implication').waitFor();
    assert.equal(await conclusion.count(), 0);
    assert.doesNotMatch(await page.locator('.tutorial-status').innerText(), /Prop/);
    await flip('implication');
    await capture('arrow');
    await next.click();
    await flip('h');
    await conclusion.waitFor();
    await next.click();
    const method = id => page.locator(`.method-item[data-method-id="${id}"]`);
    const slots = page.locator('.proof-method[data-method-for="root"] .method-slot');
    await page.locator('.proof-link[data-line-for="root"]').waitFor();
    assert.equal(await page.locator('.tutorial').count(), 0);
    assert.equal(await method('exact').getAttribute('data-arity'), '2');
    const guide = page.locator('.proof-guide');
    const atStep = async index => {
      await page.locator(`.proof-guide[data-step="${index}"]`).waitFor();
      assert.equal(await guide.getByRole('button', {name: '下一步'}).isVisible(), index < 4);
    };
    for (const [i, text] of ['h : P → Q', 'hp : P', 'h hp'].entries()) {
      await atStep(i + 1);
      assert.ok((await guide.innerText()).includes(text));
      await guide.getByRole('button', {name: '下一步'}).click();
    }
    await atStep(4);
    await capture('direct-proof');
    const drag = async (id, target, valid = true) => {
      if (valid) await target.hover({trial: true});
      const source = await method(id).locator('code').boundingBox();
      const dest = await target.boundingBox();
      await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
      await page.mouse.down();
      await page.mouse.move(dest.x + dest.width / 2, dest.y + dest.height / 2, {steps: 15});
      assert.equal(await target.evaluate(el => el.classList.contains('drop-snapped')), valid);
      await page.mouse.up();
    };
    const link = page.locator('.proof-link[data-line-for="root"]');
    const goal = page.locator('.proof-goal[data-target-id="root"]');
    const start = await method('exact').locator('.arity-value').boundingBox();
    const q = await goal.boundingBox();
    const line = await link.boundingBox();
    const pickExact = async () => {
      await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
      await page.mouse.down();
    };
    await pickExact();
    await page.mouse.move(q.x - 120, q.y, {steps: 12});
    await page.mouse.up();
    await atStep(4);
    assert.match(await guide.innerText(), /回车键/);
    assert.equal(await slots.count(), 0);
    await pickExact();
    for (const x of [line.x + line.width - 4, line.x + line.width / 2, q.x + q.width / 2, q.x + 2]) {
      await page.mouse.move(x, q.y + q.height / 2, {steps: 8});
      assert.ok(await link.evaluate(el => el.classList.contains('drop-snapped')));
    }
    await page.mouse.up();
    await slots.nth(1).waitFor();
    assert.equal(await slots.count(), 2);
    await atStep(5);
    const checkPanel = () => page.waitForFunction(() => {
      const panel = document.querySelector('.proof-guide-panel').getBoundingClientRect();
      const branch = document.querySelector('.proof-branch[data-goal-id="root"]').getBoundingClientRect();
      return panel.right <= branch.left || panel.bottom <= branch.top ||
        panel.left >= branch.right || panel.top >= branch.bottom;
    });
    await checkPanel();
    await capture('first-slot');
    await drag('h', slots.last(), false);
    assert.equal(await guide.getAttribute('data-step'), '5');
    assert.equal(await page.locator('.method-slot.is-empty').count(), 2);
    await drag('h', slots.first());
    assert.equal(await slots.first().locator('.slot-term-label').innerText(), 'h');
    await atStep(6);
    await checkPanel();
    await capture('second-slot');
    await drag('hp', slots.first(), false);
    assert.equal(await guide.getAttribute('data-step'), '6');
    assert.equal(await slots.first().locator('.slot-term-label').innerText(), 'h');
    await drag('hp', slots.last());
    await guide.waitFor({state: 'detached'});
    await page.locator('.completion-title').waitFor();
    assert.match(await page.locator('.completion-sub').innerText(), /exact.*1 步/);
    await capture('completed');
    await page.getByRole('button', {name: '重新挑战'}).click();
    await page.locator('.proof-link.proof-stub[data-line-for="root"]').waitFor();
    assert.equal(await guide.count(), 0);
    await page.getByRole('button', {name: '返回关卡树'}).click();
    await page.locator('.node-circle[data-level-id="level_02_2"]').click();
    await page.getByRole('button', {name: '进入关卡', exact: true}).click();
    for (let i = 1; i <= 6; i++) {
      await atStep(i);
      await page.keyboard.press('Enter');
    }
    await page.locator('.completion-title').waitFor();
    await guide.waitFor({state: 'detached'});
    assert.deepEqual(errors, []);
    console.log('2.1 → 2.2 passed, including guided drops, wrong slots, reset and keyboard proof.');
  } finally {
    await browser.close();
  }
})();
