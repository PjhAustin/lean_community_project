export type Category = "type" | "term" | "proposition" | "proof" | "operation";

export interface GameModule {
  id: string;
  name: string;
  expression: string;
  type: string;
  category: Category;
  contextId: string;
  checkTarget: string;
  description: string;
  visualTypeKey: string | null;
  colorSourceId: string | null;
  checkable: boolean;
}

export interface ProofMethod {
  id: string; label: string; kind: "tactic" | "term";
  introduces?: string | null;
  maxArguments?: 1 | 2 | 3;
  initialArguments?: 1 | 2 | 3;
  operation: "apply" | "exact" | "intro" | null; expression: string | null;
  codeExamples: string[];
}
export interface TreeExplanation {
  methodId: string;
  arguments: string[];
  goal: string;
  text: string;
}

export interface ProofGuideStep {
  text: string;
  focus: "none" | "propositions" | "hypothesis" | "implication" | "proof" | "apply" | "exact" | "apply_h" | "exact_h" | "exact_hp" | "current_goal" | "intro" | "assumption" | "assumptions" | "premise";
  advance: "next" | "drop_apply" | "drop_exact" | "drop_h" | "drop_hp" | "drop_intro";
}

export interface TreeExercise {
  practiceLevelId?: string | null;
  completionNote?: string | null;
  guide?: ProofGuideStep[];
  explanations?: TreeExplanation[];
  nextLabel?: string | null;
  prompt: string;
  contextId: string;
  rootGoal: { id: string; expression: string };
  methods: ProofMethod[];
  engine: "lean" | null;
  goalVisualTypeKey: string | null;
  nextLevelId: string | null;
}

export interface ProofStep { targetId: string; methodId: string; arguments: string[] }
export interface TreeNode {
  id: string; parentId: string | null; expression: string; context: string;
  open: boolean; method: string | null; arguments: string[];
}
export interface TreeState {
  ok: boolean; complete: boolean; nodes: TreeNode[]; steps: ProofStep[];
  diagnostics: {severity: string; data: string}[]; source: string;
}
export interface CodeExercise {
  goal?: string | null;
  hints?: string[];
  practiceLevelId?: string | null;
  completionNote?: string | null;
  testReferenceSteps?: ProofStep[];
  showGuide?: boolean;
  prompt: string;
  contextId: string;
  starterCode: string;
  allowedMethods: ProofMethod[];
  referenceLevelId: string | null;
  engine: "lean" | null;
}

export interface CodeInfo {
  ok: boolean; complete: boolean;
  goals: {context: string; expression: string}[];
  diagnostics: {severity: string; data: string}[];
  errorLine: number | null;
}
export interface TutorialQuestion {
  prompt: string;
  choices: string[];
  answer: string;
  explanation: string;
  reviewCardId: string;
  reviewParagraph?: number | null;
}

export interface Tutorial {
  questions?: TutorialQuestion[];
  title?: string;
  columns?: 2 | 4 | 6;
  diagramLabel?: string;
  universeLabel: string | null;
  cards: (GameModule & {front: string; flipLabel?: string | null; row: number; column: number; examples: string; note: string})[];
  edges: {fromId: string; toId: string; relation?: "type" | "implication" | "application"; labelCardId?: string | null}[];
  pages: {title: string; columns?: 2 | 4 | 6 | null; paragraphs: string[]; visibleIds: string[]; flipIds: string[]; buttonLabel: string;
    afterFlipText?: string | null;
    leadIn?: {row: number; column?: number; columnSpan?: number | null; paragraphs: string[]} | null;
    cardPositions?: Record<string, {row: number; column: number; offsetTop?: number}>;
    conversion?: {afterId: string; label: string; inputLabel: string; outputLabel: string} | null;
  }[];
  nextLevelId: string | null;
}

export interface Level {
  id: string;
  title: string;
  kind: "markdown" | "tree" | "code" | "tutorial";
  tutorial: Tutorial | null;
  introduction?: Tutorial | null;
  markdownFile: string | null;
  tree: TreeExercise | null;
  code: CodeExercise | null;
  contexts?: {id: string; bindings: {name: string; type: string}[]}[];
  modules: GameModule[];
}

export interface Colors {
  typeColors: Record<string, string>;
  categoryColors: Record<string, string>;
  interface: { surface: string; text: string; border: string };
}

export interface Atlas {
  groups: { id: string; label: string; visualTypeKey: string;
    entries: { id: string; label: string; visualTypeKey: string }[] }[];
}

export interface Diagnostic {
  severity: "trace" | "info" | "warning" | "error";
  data: string;
  pos: { line: number; column: number };
}

export interface CheckResult {
  levelId: string;
  moduleId: string;
  contextId: string;
  target: string;
  ok: boolean;
  inferredType: string | null;
  diagnostics: Diagnostic[];
}
