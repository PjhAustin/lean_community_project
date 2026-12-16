const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {createRequire} = require('node:module');
const path = require('node:path');
const {readProofIntroduction} = require('./browser-helpers.cjs');
const {chromium} = createRequire(path.join(path.resolve(process.argv[2]),'tools.cjs'))('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const out='/private/tmp/lean-proof-guide'; await fs.mkdir(out,{recursive:true});
 try {
  const page=await browser.newPage({viewport:{width:1600,height:1000}});
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(r.url().endsWith('/tree/apply')) requests.push(r.postDataJSON());});
  await page.goto('http://127.0.0.1:8000');
  await page.locator('.chapter-card').first().click();
  await page.locator('[data-level-id="level_02"]').click();
  await page.getByRole('button',{name:'进入关卡',exact:true}).click();
  await readProofIntroduction(page,false);
  const overlay=page.locator('.proof-guide');
  const next=()=>overlay.getByRole('button',{name:'下一步'});
  assert.match(await overlay.innerText(),/第一次证明/);
  for(let i=1;i<=5;i++) {
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.equal(await overlay.getAttribute('data-step'),String(i));
   await page.screenshot({path:out+`/step-${i}.png`,fullPage:true});
   if(i>1 && i<5) {
    const anchor=page.locator(`[data-context-line="${i-2}"]`);
    assert.equal(await anchor.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),true);
   }
   if(i<5) await next().click();
  }
  assert.equal(await next().isVisible(),false);
  const exact=page.locator('.method-item[data-method-id="exact"]');
  assert.equal(await exact.evaluate(el=>{
   const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  }),false);
  const source=await page.locator('.method-item[data-method-id="apply"] code').boundingBox();
  const target=await page.locator('.proof-link[data-line-for="root"]').boundingBox();
  await page.mouse.move(source.x+source.width/2,source.y+source.height/2);
  await page.mouse.down();
  await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:14});
  await page.mouse.up();
  await page.locator('.proof-guide[data-step="6"]').waitFor();
  const method=page.locator('.proof-method[data-method-for="root"]');
  assert.equal(await method.locator('.method-slot.is-empty').count(),1);
  assert.equal(await page.locator('.goal-expression').innerText(),'Q');
  assert.equal(requests.length,0);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.screenshot({path:out+'/step-6.png',fullPage:true});
  let first=true;
  await page.route('**/api/levels/level_02/tree/apply',route=>{
    if(first){first=false;return route.fulfill({status:503,json:{error:{code:'LEAN_UNAVAILABLE',message:'Lean backend unavailable'}}});}
    return route.continue();
  });
  const h=await page.locator('.method-item[data-method-id="h"] code').boundingBox();
  const slot=await method.locator('.method-slot').boundingBox();
  await page.mouse.move(h.x+h.width/2,h.y+h.height/2); await page.mouse.down();
  await page.mouse.move(slot.x+slot.width/2,slot.y+slot.height/2,{steps:14}); await page.mouse.up();
  await page.locator('.proof-guide-feedback').filter({hasText:'重新拖入 h 重试'}).waitFor();
  assert.equal(await overlay.getAttribute('data-step'),'6');
  assert.equal(await page.locator('.goal-expression').innerText(),'Q');
  assert.equal(await page.locator('[data-target-id="goal_1"]').count(),0);
  const retryH=await page.locator('.method-item[data-method-id="h"] code').boundingBox();
  const retrySlot=await page.locator('.proof-method[data-method-for="root"] .method-slot').boundingBox();
  await page.mouse.move(retryH.x+retryH.width/2,retryH.y+retryH.height/2); await page.mouse.down();
  await page.mouse.move(retrySlot.x+retrySlot.width/2,retrySlot.y+retrySlot.height/2,{steps:14}); await page.mouse.up();
  await page.locator('[data-target-id="goal_1"]').waitFor();
  await page.locator('.proof-guide[data-step="7"]').waitFor();
  assert.match(await overlay.innerText(),/现在的证明目标是 P[\s\S]*hp : P[\s\S]*自行/);
  await page.screenshot({path:out+'/step-7.png',fullPage:true});
  await overlay.getByRole('button',{name:'开始尝试'}).click();
  await overlay.waitFor({state:'detached'});
  assert.equal(await page.locator('[data-target-id="goal_1"] .goal-expression').innerText(),'P');
  assert.equal(await method.getAttribute('data-locked'),'true');
  assert.equal(await method.locator('.node-remove-btn').isDisabled(),true);
  assert.equal(await method.locator('.slot-clear-btn').isDisabled(),true);
  assert.equal(await method.locator('.arity-btn').last().isDisabled(),true);
  assert.equal(await page.locator('.proof-link[data-line-for="root"]').getAttribute('aria-disabled'),'true');
  assert.equal(await method.locator('.method-slot').getAttribute('aria-disabled'),'true');
  assert.equal(await page.getByRole('button',{name:'撤销',exact:true}).isDisabled(),true);
  await page.keyboard.press('Control+z');
  await page.getByRole('button',{name:'重置',exact:true}).click();
  assert.equal(await page.locator('[data-target-id="goal_1"] .goal-expression').innerText(),'P');
  assert.equal(await method.locator('.method-slot code').innerText(),'h');
  assert.equal(await method.locator('.node-remove-btn').isDisabled(),true);
  await page.screenshot({path:out+'/locked-prefix.png',fullPage:true});
  // The next proof operation is chosen by the player, not installed by the guide.
  assert.equal(await page.locator('.proof-method[data-method-for="goal_1"]').count(),0);
  const exactSource=await page.locator('.method-item[data-method-id="exact"] code').boundingBox();
  const nextLine=await page.locator('.proof-link[data-line-for="goal_1"]').boundingBox();
  await page.mouse.move(exactSource.x+exactSource.width/2,exactSource.y+exactSource.height/2);await page.mouse.down();
  await page.mouse.move(nextLine.x+nextLine.width/2,nextLine.y+nextLine.height/2,{steps:12});await page.mouse.up();
  const hp=await page.locator('.method-item[data-method-id="hp"] code').boundingBox();
  const lastSlot=await page.locator('.proof-method[data-method-for="goal_1"] .method-slot').boundingBox();
  await page.mouse.move(hp.x+hp.width/2,hp.y+hp.height/2);await page.mouse.down();
  await page.mouse.move(lastSlot.x+lastSlot.width/2,lastSlot.y+lastSlot.height/2,{steps:12});await page.mouse.up();
  await page.locator('.completion-card').waitFor();
  assert.equal(await page.getByRole('button',{name:'代码预览',exact:true}).count(),0);
  assert.equal(await page.locator('.completion-card pre, .completion-code, .code-preview-lines').count(),0);

  await page.getByRole('button',{name:'返回关卡树',exact:true}).click();
  assert.equal(await page.locator('.proof-guide').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Seven-step spotlight passed: masks, focus holes, ordered steps, required drag, no premature Lean call, real P subgoal and cleanup. Screenshots: '+out);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
