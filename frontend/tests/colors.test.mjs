import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { moduleColor } from '../dist/color-resolver.js';

const level = JSON.parse(readFileSync(new URL('../../tests/fixtures/check_level.json', import.meta.url), 'utf8'));
const colors = JSON.parse(readFileSync(new URL('../../config/colors.json', import.meta.url), 'utf8'));
const find = id => level.modules.find(module => module.id === id);

test('ordinary terms and propositions inherit their referenced type color', () => {
  for (const [source, term] of [['nat', 'nat_x'], ['abstract_a', 'abstract_x'], ['prop', 'proposition_p']]) {
    assert.equal(moduleColor(find(source), level.modules, colors), moduleColor(find(term), level.modules, colors));
  }
});

test('proof category color takes precedence over any type color reference', () => {
  const proof = { ...find('proof_hp'), colorSourceId: 'prop' };
  assert.equal(moduleColor(proof, level.modules, colors), colors.categoryColors.proof);
  assert.notEqual(moduleColor(proof, level.modules, colors), moduleColor(find('proposition_p'), level.modules, colors));
});

test('visual colors do not depend on comparing Lean type names', () => {
  const modules = level.modules.map(module => ({ ...module, type: 'unrelated metadata' }));
  for (const module of modules) {
    assert.equal(moduleColor(module, modules, colors), moduleColor(find(module.id), level.modules, colors));
  }
});

test('missing color references are errors, not a misleading fallback color', () => {
  assert.throws(() => moduleColor({ ...find('nat_x'), colorSourceId: 'missing' }, level.modules, colors));
});

test('configured teaching text excludes the deferred topic and proof operations', () => {
  assert.doesNotMatch(readFileSync(new URL("../../levels/content/level_01.md", import.meta.url), "utf8"), /\bType\b/);
  for (const module of level.modules) assert.doesNotMatch(module.expression, /\bType\b/);
  assert.equal(find('proof_hp').checkable, false);
});
