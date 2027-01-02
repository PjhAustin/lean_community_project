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
  explainProofState,
  summarizeLeanError,
} from '../dist/components/proof-feedback.js';

const { tree } = JSON.parse(readFileSync(new URL('../../tests/fixtures/proof/levels/level_02.json', import.meta.url)));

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

test('3.2 exposes hp only in the introduced context and keeps it on guided reset', async () => {
  const { visibleProofMethods } = await import('../dist/components/method-book.js');
  const { tree } = JSON.parse(readFileSync(new URL('../../levels/level_03_2.json', import.meta.url)));
  const history = new ProofHistory();
  const root = { id: 'root', context: 'P : Prop', expression: 'P → P', open: true };
  const initial = { steps: [], nodes: [root] };
  const introduced = {
    steps: [{targetId: 'root', methodId: 'intro', arguments: ['hp']}],
    nodes: [{...root, open: false}, {id: 'goal_1', context: 'P : Prop\nhp : P', expression: 'P', open: true}],
  };
  const visible = () => [...visibleProofMethods(tree.methods, history.current().state.nodes.at(-1).context)];
  history.reset(initial);
  assert.deepEqual(visible(), ['intro', 'exact']);
  history.push(initial, new Map([['root', {methodId: 'intro', slots: ['hp']}]]));
  assert.deepEqual(visible(), ['intro', 'exact']);
  history.replaceCurrent(introduced, new Map());
  assert.deepEqual(visible(), ['exact', 'hp']);
  history.reset(introduced);
  history.push(introduced, new Map([['goal_1', {methodId: 'exact', slots: [null]}]]));
  history.undo();
  assert.equal(history.canUndo(), false);
  assert.deepEqual(visible(), ['exact', 'hp']);
  history.reset(initial);
  assert.deepEqual(visible(), ['intro', 'exact']);
});

test('3.3 shows one intro at a time and keeps both proofs for the final choice', async () => {
  const { visibleProofMethods } = await import('../dist/components/method-book.js');
  for (const id of ['level_03_3', 'level_03_3_practice']) {
    const { tree } = JSON.parse(readFileSync(new URL(`../../levels/${id}.json`, import.meta.url)));
    const visible = context => [...visibleProofMethods(tree.methods, context)];
    assert.deepEqual(visible('P Q : Prop'), ['intro', 'exact']);
    assert.deepEqual(visible('P Q : Prop\nhp : P'), ['intro_q', 'exact', 'hp']);
    assert.deepEqual(visible('P Q : Prop\nhp : P\nhq : Q'), ['exact', 'hp', 'hq']);
  }
});

test('3.4 highlights the whole premise and reveals the rule only after its intro', async () => {
  const {outerPremise} = await import('../dist/components/proof-guide.js');
  const {visibleProofMethods} = await import('../dist/components/method-book.js');
  const {tree} = JSON.parse(readFileSync(new URL('../../levels/level_03_4.json', import.meta.url)));
  assert.equal(outerPremise(tree.rootGoal.expression), '(P → Q)');
  assert.equal(outerPremise('((P → Q) → R) → S'), '((P → Q) → R)');
  assert.equal(outerPremise('P'), undefined);
  const {tree: practice} = JSON.parse(readFileSync(new URL(`../../levels/${tree.practiceLevelId}.json`, import.meta.url)));
  assert.equal(outerPremise(practice.rootGoal.expression), 'P');
  assert.deepEqual([...visibleProofMethods(tree.methods, 'P Q : Prop\nh : P → Q')], ['exact', 'h']);
  const available = context => visibleProofMethods(practice.methods, context);
  assert.ok(!available('P Q : Prop').has('h'));
  assert.ok(!available('P Q : Prop\nhp : P').has('h'));
  assert.deepEqual([...available('P Q : Prop\nhp : P\nh : P → Q')], ['apply', 'exact', 'hp', 'h']);
});

test('3.7 makes intro available again when apply produces an implication', async () => {
  const {visibleProofMethods} = await import('../dist/components/method-book.js');
  const {tree} = JSON.parse(readFileSync(new URL('../../levels/level_03_7.json', import.meta.url)));
  const context = 'P Q R : Prop\nh : (P → Q) → R\nhq : Q';
  const available = goal => visibleProofMethods(tree.methods, context, goal);
  assert.ok(!available('R').has('intro_hp'));
  assert.ok(available('P → Q').has('intro_hp'));
  assert.ok(!available('P → Q').has('hp'));
  const final = visibleProofMethods(tree.methods, context + '\nhp : P', 'Q');
  assert.ok(final.has('hp') && final.has('hq') && !final.has('intro_hp'));
});
