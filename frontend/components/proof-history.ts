import type { ProofStep, TreeState } from "../models.js";

export interface Draft {
  methodId: string;
  slots: (string | null)[];
}

export interface ProofSnapshot {
  state: TreeState;
  drafts: [string, Draft][];
}

export class ProofHistory {
  private entries: ProofSnapshot[] = [];
  private cursor = -1;

  reset(initialState: TreeState): void {
    this.entries = [{ state: structuredClone(initialState), drafts: [] }];
    this.cursor = 0;
  }

  push(state: TreeState, drafts: Map<string, Draft>): void {
    this.cursor++;
    this.entries.length = this.cursor;
    this.replaceCurrent(state, drafts);
  }

  // Lean settles the edit at the current cursor; it is not another user action.
  replaceCurrent(state: TreeState, drafts: Map<string, Draft>): void {
    if (this.cursor < 0) throw new Error("ProofHistory is empty");
    this.entries[this.cursor] = {
      state: structuredClone(state),
      drafts: [...drafts.entries()].map(([k, v]) => [k, { methodId: v.methodId, slots: [...v.slots] }]),
    };
  }

  current(): ProofSnapshot {
    if (this.cursor < 0 || !this.entries[this.cursor]) {
      throw new Error("ProofHistory is empty");
    }
    return this.entries[this.cursor]!;
  }

  canUndo(): boolean {
    return this.cursor > 0;
  }

  canRedo(): boolean {
    return this.cursor >= 0 && this.cursor < this.entries.length - 1;
  }

  undo(): ProofSnapshot | null {
    if (!this.canUndo()) return null;
    this.cursor--;
    return this.cloneSnapshot(this.entries[this.cursor]!);
  }

  redo(): ProofSnapshot | null {
    if (!this.canRedo()) return null;
    this.cursor++;
    return this.cloneSnapshot(this.entries[this.cursor]!);
  }

  private cloneSnapshot(snapshot: ProofSnapshot): ProofSnapshot {
    return {
      state: structuredClone(snapshot.state),
      drafts: snapshot.drafts.map(([k, v]) => [k, { methodId: v.methodId, slots: [...v.slots] }]),
    };
  }
}

export function affectedDownstreamSteps(steps: ProofStep[], targetId: string): number {
  const index = steps.findIndex(step => step.targetId === targetId);
  if (index < 0) return 0;
  return steps.length - index - 1;
}
