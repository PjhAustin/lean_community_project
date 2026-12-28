const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs/promises');
const { chromium } = createRequire(path.join(path.resolve(process.argv[2]), 'tools.cjs'))('playwright');
(async () => {
 const browser = await chromium.launch({ channel: 'chrome', headless: true });
 const out = '/private/tmp/lean-logic-navigation';
 await fs.mkdir(out, { recursive: true });
 try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:8000');
  await page.locator('.chapter-card').first().waitFor();
  assert.equal(await page.locator('.chapter-card').count(), 9);
  await page.screenshot({ path: out + '/chapters.png', fullPage: true });
  await page.locator('.chapter-card').first().click();
  await page.locator('.chapter-tree').waitFor();
  assert.deepEqual(await page.locator('.node-circle').allTextContents(), ['1.1', '1.2', '1.3', '1.4', '1.4.1']);
  const catalog = await (await page.request.get('http://127.0.0.1:8000/api/chapters')).json();
  assert.equal(await page.locator('.node-circle:disabled').count(), catalog.unlockAll ? 0 : 3);
  const cards = await page.locator('.tree-node').evaluateAll(items => items.map(item => item.getBoundingClientRect()));
  assert.ok(cards[2].top - cards[3].bottom > 10, 'levels should have room for the connecting line');
  assert.ok(cards[4].left > cards[3].right);
  assert.equal(Math.round(cards[4].top + cards[4].height / 2), Math.round(cards[3].top + cards[3].height / 2));
  assert.equal(await page.locator('.node-circle').first().isEnabled(), true);
  if (catalog.unlockAll) {
   await page.locator('[data-level-id="level_01_4_1"]').click();
   await page.getByRole('button', {name: '进入关卡', exact: true}).click();
   await page.locator('.proof-guide[data-kind="code"]').waitFor();
   assert.match(await page.locator('.reference-tree-pane .pane-title').innerText(), /示例证明树/);
   await page.locator('.proof-guide button').click();
   await page.locator('.method-code-button[data-method-id="exact"]').click();
   await page.getByRole('button', {name:'开始编写'}).click();
   await page.locator('#proof-code').fill('exact h');
   await page.getByRole('button', {name:'提交检查'}).click();
   await page.locator('.info-summary.is-success').waitFor();
   await page.getByRole('button', {name:'返回关卡树'}).click();
   await page.locator('.tree-node-completed [data-level-id="level_01_4_1"]').waitFor();
   assert.equal(await page.locator('[data-level-id="level_01_4"]').getAttribute('data-status'), 'available');
  }
  await page.locator('.node-circle').first().click();
  await page.locator('.markdown h2').waitFor();
  assert.match(await page.locator('.markdown').innerText(), /Nat/);
  await page.screenshot({ path: out + '/introduction.png', fullPage: true });
  await page.getByRole('button', { name: '关闭介绍' }).click();
  await page.locator('.introduction-panel').waitFor({state:'hidden'});
  await page.locator('.node-circle').first().focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '进入关卡', exact: true }).click();
  await page.locator(".tutorial").waitFor();
  assert.equal(await page.locator(".module-card").count(), 0);
  await page.getByRole('button', { name: '返回关卡树' }).click();
  await page.getByRole('button', { name: '返回章节' }).click();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.locator('.chapter-card').first().click();
  await page.locator('.chapter-tree').waitFor();
  await page.locator('.node-circle').first().click();
  await page.locator('.markdown').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: out + '/mobile.png', fullPage: true });

  // Synthetic metadata only tests generic branching/locking, adds no game levels.
  const fixture = { completedLevelIds: ['a'], chapters: [{ id: 'fixture', title: '布局测试', description: '', nodes: [
   { id: 'a', title: 'A', prerequisites: [] }, { id: 'b', title: 'B', prerequisites: ['a'] },
   { id: 'c', title: 'C', prerequisites: ['b'] }, { id: 'd', title: 'D', prerequisites: ['a', 'b'] }
  ] }] };
  fixture.chapters.push(...Array.from({ length: 4 }, (_, i) => ({...fixture.chapters[0], id: 'fixture' + i})));
  await page.route('**/api/chapters', route => route.fulfill({ json: fixture }));
  await page.reload();
  await page.locator('.chapter-card').first().waitFor();
  const strip = page.locator('.chapter-strip');
  assert.ok(await strip.evaluate(el => el.scrollWidth > el.clientWidth));
  await strip.hover();
  await page.mouse.wheel(500, 0);
  await page.waitForFunction(() => document.querySelector('.chapter-strip').scrollLeft > 0);
  await strip.focus();
  await page.keyboard.press('Home');
  await page.waitForFunction(() => {
   const s=document.querySelector('.chapter-strip'),card=s.querySelector('.chapter-card');
   const a=s.getBoundingClientRect(),b=card.getBoundingClientRect();
   return s.dataset.settling==='false' && Math.abs(b.left+b.width/2-a.left-a.width/2)<1;
  });
  await page.locator('.chapter-card').first().click();
  await page.locator('.chapter-tree').waitFor();
  assert.equal(await page.locator('svg line').count(), 4);
  assert.equal(await page.locator('[data-level-id="b"]').isEnabled(), true);
  assert.equal(await page.locator('[data-level-id="c"]').isDisabled(), true);
  assert.equal(await page.locator('[data-level-id="d"]').isDisabled(), true);
  const source = '# 标题\n\n**重点** 与 `Nat`\n\n- 条目\n\n<script>window.bad = true</script>';
  await page.route('**/api/levels/b/introduction', route => route.fulfill({ body: source, contentType: 'text/markdown' }));
  await page.locator('[data-level-id="b"]').click();
  await page.locator('.markdown strong').waitFor();
  assert.equal(await page.locator('.markdown script').count(), 0);
  assert.equal(await page.evaluate(() => window.bad), undefined);
  assert.equal(await page.locator('.markdown li').innerText(), '条目');
  assert.deepEqual(errors, []);
  console.log('Navigation passed: chapters, sidebar Markdown, close/back, keyboard, tutorial entry, mobile, scroll, branches, all-prerequisite locking, safe Markdown. Screenshots: ' + out);
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
