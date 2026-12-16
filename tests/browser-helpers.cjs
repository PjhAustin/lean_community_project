// Follow the same required reading sequence as a player; no state is bypassed.
async function readProofIntroduction(page, completeGuide = true) {
 await page.locator('.tutorial-section-title').filter({hasText: 'Proof & Implication'}).waitFor();
 await page.getByRole('button', {name: '下一页', exact: true}).click();
 await page.locator('.tutorial-card[data-card-id="proof_hp"]').click();
 await page.getByRole('button', {name: '下一页', exact: true}).click();
 await page.locator('.tutorial-card[data-card-id="implication"]').click();
 await page.locator('.tutorial-card[data-card-id="proof_h"]').click();
 await page.getByRole('button', {name: '下一页', exact: true}).click();
 await page.locator('.tutorial-card[data-card-id="tactic_exact"]').click();
 await page.locator('.tutorial-card[data-card-id="tactic_apply"]').click();
 await page.getByRole('button', {name: '进入证明操作', exact: true}).click();
 await page.locator('.live-tree .proof-goal[data-target-id="root"]').waitFor();
 await page.locator('.proof-guide[data-step="1"]').waitFor();
 if (completeGuide) {
  for (let i=0;i<4;i++) await page.locator('.proof-guide').getByRole('button', {name: '下一步'}).click();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const source = await page.locator('.method-item[data-method-id="apply"] code').boundingBox();
  const target = await page.locator('.proof-link[data-line-for="root"]').boundingBox();
  await page.mouse.move(source.x+source.width/2, source.y+source.height/2);
  await page.mouse.down();
  await page.mouse.move(target.x+target.width/2, target.y+target.height/2, {steps:12});
  await page.mouse.up();
  await page.locator('.proof-guide[data-step="6"]').waitFor();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const h = await page.locator('.method-item[data-method-id="h"] code').boundingBox();
  const slot = await page.locator('.proof-method[data-method-for="root"] .method-slot').boundingBox();
  await page.mouse.move(h.x+h.width/2,h.y+h.height/2); await page.mouse.down();
  await page.mouse.move(slot.x+slot.width/2,slot.y+slot.height/2,{steps:12}); await page.mouse.up();
  await page.locator('.proof-guide[data-step="7"]').getByRole('button', {name:'开始尝试'}).click();
  await page.locator('.proof-guide').waitFor({state:'detached'});
  // The guided apply h prefix is now the locked baseline; continue at goal P.
 }

}
module.exports = {readProofIntroduction};
