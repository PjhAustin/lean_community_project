// Uses an existing Playwright installation; adds no application dependencies.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createRequire } = require('node:module');
const { chromium } = createRequire(path.join(path.resolve(process.argv[2]), 'tools.cjs'))('playwright');
(async () => {
 const browser = await chromium.launch({ channel: 'chrome', headless: true });
 const output = '/private/tmp/lean-logic-kinds';
 await fs.mkdir(output, { recursive: true });
 try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [], checks = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().endsWith('/api/check')) checks.push(request); });
  const enter = async () => {
   await page.goto('http://127.0.0.1:8000');
   await page.locator('.chapter-card').first().click();
   await page.locator('.node-circle').first().click();
   await page.getByRole('button', { name: '进入关卡', exact: true }).click();
   await page.locator('.atlas-sidebar').waitFor();
  };
  await enter();
  assert.equal(await page.locator('.markdown-lesson').count(), 1);
  assert.equal(await page.locator('.module-card, .lesson .check-button').count(), 0);
  assert.match(await page.locator('.markdown-lesson').innerText(), /x : Nat/);
  assert.doesNotMatch(await page.locator('.markdown-lesson').innerText(), /\bType\b|点击检查/);
  assert.equal(checks.length, 0);
  const atlas = page.getByRole('complementary', { name: '图鉴册' });
  assert.equal(await atlas.locator('.atlas-group').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(226, 232, 240)');
  await atlas.getByRole('button', { name: 'Type', exact: true }).click();
  assert.deepEqual(await atlas.locator('.atlas-entry').allTextContents(), ['Nat', 'Prop']);
  assert.deepEqual(await atlas.locator('.atlas-entry').evaluateAll(items => items.map(el => getComputedStyle(el).backgroundColor)), ['rgb(219, 234, 254)', 'rgb(254, 243, 199)']);
  await page.screenshot({ path: output + '/markdown.png', fullPage: true });
  await atlas.getByRole('button', { name: '收起图鉴册' }).click();
  assert.equal(await atlas.locator('.atlas-content').isVisible(), false);
  await atlas.getByRole('button', { name: '展开图鉴册' }).click();
  assert.equal(await atlas.locator('.atlas-entry').count(), 2);
  await page.setViewportSize({ width: 375, height: 812 });
  await atlas.getByRole('button', { name: '收起图鉴册' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: output + '/markdown-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  // Synthetic exercise metadata exercises framework UI only. No new levels
  // are installed, and no successful Lean/proof response is fabricated.
  const base = { id: 'level_01', title: '框架测试占位', markdownFile: null, modules: [], tree: null, code: null };
  let fixture = { ...base, kind: 'tree', tree: { prompt: '树形框架测试', contextId: 'ctx', rootGoal: { id: 'root', expression: '目标占位' }, methods: [{ id: 'method_a', label: '方法占位' }] } };
  const submissions = [];
  await page.route('**/api/levels/level_01', route => route.fulfill({ json: fixture }));
  await page.route('**/api/levels/level_01/tree/apply', route => {
   submissions.push(route.request().postDataJSON());
   return route.fulfill({ status: 501, json: { error: { code: 'PROOF_ENGINE_NOT_CONFIGURED' } } });
  });
  await enter();
  await page.locator('.method-block').dragTo(page.locator('.proof-goal'));
  await page.getByRole('status').filter({ hasText: '本次没有执行检查' }).waitFor();
  assert.deepEqual(submissions, [{ targetId: 'root', methodId: 'method_a' }]);
  assert.equal(await page.locator('.proof-goal').count(), 1);
  await page.screenshot({ path: output + '/tree-framework.png', fullPage: true });

  fixture = { ...base, kind: 'code', code: { prompt: '代码框架测试', contextId: 'ctx', starterCode: '', allowedMethods: [{ id: 'method_a', label: '方法占位' }] } };
  let codeBody;
  await page.route('**/api/levels/level_01/code/check', route => {
   codeBody = route.request().postDataJSON();
   return route.fulfill({ status: 501, json: { error: { code: 'PROOF_ENGINE_NOT_CONFIGURED' } } });
  });
  await enter();
  await page.getByLabel('受控证明代码').fill('framework test input');
  await page.getByRole('button', { name: '提交检查', exact: true }).click();
  await page.getByRole('status').filter({ hasText: '本次没有执行检查' }).waitFor();
  assert.deepEqual(codeBody, { source: 'framework test input' });
  assert.equal(await page.getByLabel('受控证明代码').inputValue(), 'framework test input');
  await page.screenshot({ path: output + '/code-framework.png', fullPage: true });
  for (const kind of ['tree', 'code']) {
   fixture = { ...base, kind };
   await enter();
   await page.getByText(/尚未配置/).waitFor();
   assert.equal(await page.locator('.proof-goal, textarea').count(), 0);
  }
  assert.deepEqual(errors, []);
  console.log('Passed: pure Markdown without check requests; atlas colors/collapse; mobile; drag submission; controlled-code form; explicit unavailable executor; empty framework states. Screenshots: ' + output);
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
