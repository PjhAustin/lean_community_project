import { getEventListeners } from "node:events";
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ProofHistory,
  affectedDownstreamSteps,
} from '../dist/components/proof-history.js';
import { readFileSync } from 'node:fs';
import { bindProofShortcuts } from '../dist/components/live-tree.js';
import { PointerDragManager } from '../dist/components/drag-manager.js';
import {
  buildCodePreview,
  explainProofState,
  summarizeLeanError,
} from '../dist/components/proof-feedback.js';

const { tree } = JSON.parse(readFileSync(new URL('../../levels/level_02.json', import.meta.url)));

const methods = new Map([
  ['apply', { id: 'apply', label: 'apply', kind: 'tactic', operation: 'apply', expression: null, codeExamples: [] }],
  ['exact', { id: 'exact', label: 'exact', kind: 'tactic', operation: 'exact', expression: null, codeExamples: [] }],
  ['h', { id: 'h', label: 'h', kind: 'term', operation: null, expression: 'h', codeExamples: [] }],
  ['hp', { id: 'hp', label: 'hp', kind: 'term', operation: null, expression: 'hp', codeExamples: [] }],
]);

const initialState = {
  ok: true,
  complete: false,
  nodes: [{ id: 'root', parentId: null, expression: 'Q', context: 'P Q : Prop\nh : P → Q\nhp : P', open: true, method: null, arguments: [] }],
  steps: [],
  diagnostics: [],
  source: 'set_option autoImplicit false\nexample (P : Prop) (Q : Prop) (h : P → Q) (hp : P) : Q := by\n',
};

const afterApplyH = {
  ok: true,
  complete: false,
  nodes: [
    { id: 'root', parentId: null, expression: 'Q', context: 'P Q : Prop\nh : P → Q\nhp : P', open: false, method: 'apply', arguments: ['h'] },
    { id: 'goal_1', parentId: 'root', expression: 'P', context: 'P Q : Prop\nh : P → Q\nhp : P', open: true, method: null, arguments: [] },
  ],
  steps: [{ targetId: 'root', methodId: 'apply', arguments: ['h'] }],
  diagnostics: [],
  source: 'set_option autoImplicit false\nexample (P : Prop) (Q : Prop) (h : P → Q) (hp : P) : Q := by\n  apply h',
};

const afterExactHp = {
  ok: true,
  complete: true,
  nodes: [
    { id: 'root', parentId: null, expression: 'Q', context: 'P Q : Prop\nh : P → Q\nhp : P', open: false, method: 'apply', arguments: ['h'] },
    { id: 'goal_1', parentId: 'root', expression: 'P', context: 'P Q : Prop\nh : P → Q\nhp : P', open: false, method: 'exact', arguments: ['hp'] },
  ],
  steps: [
    { targetId: 'root', methodId: 'apply', arguments: ['h'] },
    { targetId: 'goal_1', methodId: 'exact', arguments: ['hp'] },
  ],
  diagnostics: [],
  source: 'set_option autoImplicit false\nexample (P : Prop) (Q : Prop) (h : P → Q) (hp : P) : Q := by\n  apply h\n  exact hp',
};

test('ProofHistory supports undo, redo, reset, and discards redo branch on new edit', () => {
  const history = new ProofHistory();
  history.reset(initialState);
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);

  const draft1 = new Map([['root', { methodId: 'apply', slots: [null] }]]);
  history.push(initialState, draft1);
  history.push(afterApplyH, new Map());
  assert.equal(history.canUndo(), true);

  const undone = history.undo();
  assert.equal(undone.state.steps.length, 0);
  assert.equal(undone.drafts[0][1].methodId, 'apply');
  assert.equal(history.canRedo(), true);

  const redone = history.redo();
  assert.equal(redone.state.steps.length, 1);
  assert.equal(history.canRedo(), false);

  history.undo();
  history.push(initialState, new Map([['root', { methodId: 'exact', slots: [null, null] }]]));
  assert.equal(history.canRedo(), false);
});

test('affectedDownstreamSteps reports how many subsequent accepted steps will be rolled back', () => {
  assert.equal(affectedDownstreamSteps(afterExactHp.steps, 'root'), 1);
  assert.equal(affectedDownstreamSteps(afterExactHp.steps, 'goal_1'), 0);
  assert.equal(affectedDownstreamSteps(initialState.steps, 'root'), 0);
});

test('buildCodePreview separates header, verified, draft, checking, and error lines', () => {
  const drafts = new Map([['goal_1', { methodId: 'exact', slots: [null] }]]);
  const lines = buildCodePreview(afterApplyH, drafts, methods, null, null);
  assert.equal(lines[0].status, 'header');
  assert.equal(lines[1].text, '  apply h');
  assert.equal(lines[1].status, 'verified');
  assert.equal(lines[1].targetId, 'root');
  assert.equal(lines[2].text, '  exact _');
  assert.equal(lines[2].status, 'draft');
  assert.equal(lines[2].targetId, 'goal_1');

  const checkingLines = buildCodePreview(afterApplyH, drafts, methods, 'goal_1', null);
  assert.equal(checkingLines[2].status, 'checking');

  const errorLines = buildCodePreview(afterApplyH, drafts, methods, null, 'goal_1');
  assert.equal(errorLines[2].status, 'error');
});

test('explainProofState adapts to apply h subgoal P, two-step completion, and errors', () => {
  const step1 = explainProofState(afterApplyH, new Map(), methods, null, tree.explanations);
  assert.match(step1.body, /P 的证明变成 Q 的证明/);

  const done = explainProofState(afterExactHp, new Map(), methods, null);
  assert.equal(done.tone, 'success');
  assert.match(done.body, /apply h/);

  const err = summarizeLeanError('Type mismatch\n  h\nhas type\n  P → Q\nbut is expected to have type\n  Q');
  assert.match(err, /P → Q.*需要 Q/);
});

test('Lean verification settles one edit and redo restores the verified state', () => {
  const history = new ProofHistory();
  history.reset(afterApplyH);
  history.push(afterApplyH, new Map([['goal_1', { methodId: 'exact', slots: [null] }]]));
  history.push(afterApplyH, new Map([['goal_1', { methodId: 'exact', slots: ['hp'] }]]));
  history.replaceCurrent(afterExactHp, new Map());
  assert.deepEqual(history.undo().drafts[0][1].slots, [null]);
  assert.deepEqual(history.redo().state, afterExactHp);
  assert.equal(history.canRedo(), false);
});

test('completion uses the verified operations and terms, including apply hp', () => {
  for (const methodId of ['apply', 'exact']) {
    for (const steps of [
      [afterApplyH.steps[0], {targetId: 'goal_1', methodId, arguments: ['hp']}],
      [{targetId: 'root', methodId, arguments: ['h', 'hp']}],
    ]) {
      const exp = explainProofState({...afterExactHp, steps}, new Map(), methods, null, tree.explanations);
      assert.ok(exp.body.includes(steps.length === 1 ? methodId + ' h hp' : 'apply h → ' + methodId + ' hp'));
      if (methodId === 'apply') assert.doesNotMatch(exp.body, /exact/);
    }
  }
});

test('unconfigured goals and arguments do not inherit level 2 hints', () => {
  const state = structuredClone(afterApplyH);
  state.nodes[1].expression = 'R';
  state.steps[0].arguments = ['f'];
  const exp = explainProofState(state, new Map(), methods, null, tree.explanations);
  assert.match(exp.body, /apply f.*R/);
  assert.doesNotMatch(exp.body, /hp|Q/);
});

test('leaving a lesson removes shortcuts and drag listeners immediately', t => {
  const host = new EventTarget();
  globalThis.window = host;
  t.after(() => { delete globalThis.window; });
  let calls = 0;
  const count = () => calls++;
  for (let i = 0; i < 3; i++) {
    const controller = new AbortController();
    const manager = new PointerDragManager({});
    bindProofShortcuts(host, controller.signal, count, count, () => manager.destroy());
    host.dispatchEvent(new Event('keydown'));
    controller.abort();
    host.dispatchEvent(new Event('keyup'));
    for (const type of ['keydown', 'keyup', 'blur']) assert.equal(getEventListeners(host, type).length, 0);
  }
  assert.equal(calls, 3);
});
