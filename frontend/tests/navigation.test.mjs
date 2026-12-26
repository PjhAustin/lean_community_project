import assert from 'node:assert/strict';
import test from 'node:test';
import { isAvailable, layoutNodes } from '../dist/navigation-model.js';

const nodes = [
  { id: 'a', prerequisites: [] },
  { id: 'b', prerequisites: ['a'] },
  { id: 'c', prerequisites: ['b'] },
  { id: 'd', prerequisites: ['b'] },
  { id: 'e', prerequisites: ['c', 'd'] },
];
test('every prerequisite must be completed; roots require none', () => {
  assert.equal(isAvailable(nodes[0], []), true);
  assert.equal(isAvailable(nodes[1], []), false);
  assert.equal(isAvailable(nodes[4], ['c']), false);
  assert.equal(isAvailable(nodes[4], ['c', 'd']), true);
});
test('branching graph places successors above prerequisites and siblings apart', () => {
  const positions = layoutNodes(nodes);
  assert.ok(positions.get('a').y > positions.get('b').y);
  assert.ok(positions.get('b').y > positions.get('c').y);
  assert.equal(positions.get('c').y, positions.get('d').y);
  assert.notEqual(positions.get('c').x, positions.get('d').x);
  assert.ok(positions.get('e').y < positions.get('c').y);
});
test('cycles and missing prerequisites fail explicitly', () => {
  assert.throws(() => layoutNodes([{ id: 'a', prerequisites: ['a'] }]));
  assert.throws(() => layoutNodes([{ id: 'a', prerequisites: ['missing'] }]));
});

test('2.1 is to the right of 2.0 at the same height, retaining its prerequisite', () => {
  const nodes = [
    { id: 'first', prerequisites: [] },
    { id: 'second', prerequisites: ['first'] },
    { id: 'second_code', prerequisites: ['second'], rightOf: 'second' },
  ];
  const positions = layoutNodes(nodes);
  assert.equal(positions.get('second_code').y, positions.get('second').y);
  assert.equal(positions.get('second').y, layoutNodes(nodes.slice(0, 2)).get('second').y);
  assert.ok(positions.get('second_code').x > positions.get('second').x);
  assert.equal(isAvailable(nodes[2], []), false);
  assert.equal(isAvailable(nodes[2], ['second']), true);
});
