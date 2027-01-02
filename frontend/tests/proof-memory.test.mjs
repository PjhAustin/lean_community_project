import assert from 'node:assert/strict';
import test from 'node:test';
import { rememberProof, getProof, forgetProof, provenLevelIds } from '../dist/proof-memory.js';

test('proof snapshots are copied on write and read', () => {
  const steps = [{ targetId: 'root', methodId: 'exact', arguments: ['h', 'hp'] }];
  rememberProof('test', steps);
  steps[0].arguments[0] = 'changed';
  const stored = getProof('test');
  assert.equal(stored[0].arguments[0], 'h');
  stored[0].arguments[0] = 'changed again';
  assert.equal(getProof('test')[0].arguments[0], 'h');
  forgetProof('test');
});

test('editing a proof removes its temporary availability', () => {
  rememberProof('test', []);
  assert.ok(provenLevelIds().includes('test'));
  forgetProof('test');
  assert.equal(getProof('test'), undefined);
  assert.ok(!provenLevelIds().includes('test'));
});

test('a two-part lesson resumes its practice and requires both proofs for completion', async () => {
  const {pendingPractice} = await import('../dist/proof-memory.js');
  rememberProof('guided', [], 'independent');
  assert.equal(pendingPractice('guided'), 'independent');
  assert.ok(!provenLevelIds().includes('guided'));
  rememberProof('independent', []);
  assert.equal(pendingPractice('guided'), undefined);
  assert.ok(provenLevelIds().includes('guided'));
  forgetProof('independent');
  assert.equal(pendingPractice('guided'), 'independent');
  forgetProof('guided');
});

test('3.8 resumes at the first unfinished exercise and only completes after all six', async () => {
  const {pendingPractice} = await import('../dist/proof-memory.js');
  const {readFileSync} = await import('node:fs');
  const root = 'level_03_8';
  let current = root;
  const sequence = [];
  for (let i = 0; i < 6; i++) {
    assert.ok(!provenLevelIds().includes(root));
    const level = JSON.parse(readFileSync(new URL('../../levels/' + current + '.json', import.meta.url)));
    assert.equal(level.kind, i < 2 ? 'tree' : 'code');
    sequence.push(current);
    const next = level[level.kind].practiceLevelId;
    rememberProof(current, [], next);
    assert.equal(pendingPractice(root), next);
    current = next;
  }
  assert.ok(provenLevelIds().includes(root));
  forgetProof(sequence[3]);
  assert.equal(pendingPractice(root), sequence[3]);
  assert.ok(!provenLevelIds().includes(root));
  sequence.forEach(forgetProof);
});
