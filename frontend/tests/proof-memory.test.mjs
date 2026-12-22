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
