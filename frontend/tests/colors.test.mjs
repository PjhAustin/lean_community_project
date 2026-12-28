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

test('tutorial terms inherit Nat and Prop colors and type cards use configured colors', () => {
  const tutorial = JSON.parse(readFileSync(new URL('../../levels/level_01_1.json', import.meta.url), 'utf8')).tutorial;
  const card = id => tutorial.cards.find(item => item.id === id);
  for (const [source, term] of [['nat', 'term_a'], ['prop', 'term_p']]) {
    assert.equal(moduleColor(card(source), tutorial.cards, colors), moduleColor(card(term), tutorial.cards, colors));
  }
  assert.equal(moduleColor(card('type'), tutorial.cards, colors), colors.typeColors.type);
});
