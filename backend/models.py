"""Transport/configuration schemas, never a Lean type checker."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


Identifier = Annotated[str, Field(pattern=r"^[A-Za-z][A-Za-z0-9_]*$", max_length=80)]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class Binding(Model):
    name: Identifier
    # Server-owned expression; Lean checks its meaning.
    type: Annotated[str, Field(min_length=1, max_length=1000)]


class Context(Model):
    id: Identifier
    bindings: list[Binding]


class GameModule(Model):
    id: Identifier
    name: str
    expression: str
    type: str
    category: Literal["type", "term", "proposition", "proof", "operation"]
    contextId: Identifier
    checkTarget: Identifier
    description: str = ""
    visualTypeKey: Identifier | None = None
    colorSourceId: Identifier | None = None
    checkable: bool = True


class ProofMethod(Model):
    id: Identifier
    label: str
    kind: Literal["tactic", "term"] = "tactic"
    introduces: Identifier | None = None
    maxArguments: Literal[1, 2, 3] = 2
    initialArguments: Literal[1, 2, 3] = 1
    operation: Literal["apply", "exact", "intro"] | None = None
    expression: Identifier | None = None
    codeExamples: list[str] = Field(default_factory=list)


class Goal(Model):
    id: Identifier
    expression: str


class TreeExplanation(Model):
    methodId: Identifier
    arguments: list[Identifier] = Field(min_length=1, max_length=3)
    goal: str
    text: str = Field(min_length=1)


class ProofGuideStep(Model):
    text: str = Field(min_length=1)
    focus: Literal["none", "propositions", "hypothesis", "implication", "proof", "apply", "exact", "apply_h", "exact_h", "exact_hp", "current_goal", "intro", "assumption", "assumptions", "premise"]
    advance: Literal["next", "drop_apply", "drop_exact", "drop_h", "drop_hp", "drop_intro"] = "next"


class TreeExercise(Model):
    practiceLevelId: Identifier | None = None
    completionNote: str | None = None
    guide: list[ProofGuideStep] = Field(default_factory=list)
    explanations: list[TreeExplanation] = Field(default_factory=list)
    nextLabel: str | None = None
    prompt: str
    contextId: Identifier
    rootGoal: Goal
    methods: list[ProofMethod]
    engine: Literal["lean"] | None = None
    goalVisualTypeKey: Identifier | None = None
    nextLevelId: Identifier | None = None


class ProofStep(Model):
    targetId: Identifier
    methodId: Identifier
    arguments: Annotated[list[Identifier], Field(max_length=3)] = Field(default_factory=list)


class CodeExercise(Model):
    goal: str | None = None
    hints: list[str] = Field(default_factory=list)
    completionNote: str | None = None
    practiceLevelId: Identifier | None = None
    testReferenceSteps: list[ProofStep] = Field(default_factory=list, max_length=32)
    prompt: str
    showGuide: bool = False
    contextId: Identifier | None = None
    starterCode: str = ""
    allowedMethods: list[ProofMethod]
    referenceLevelId: Identifier | None = None
    engine: Literal["lean"] | None = None


class TutorialCard(GameModule):
    # Server-owned display/check metadata; never accepted as a user command.
    checkTarget: Annotated[str, Field(min_length=1, max_length=1000)]
    front: str
    flipLabel: str | None = None
    row: Annotated[int, Field(ge=1, le=8)]
    column: Annotated[int, Field(ge=1, le=5)]
    examples: str = ""
    note: str = ""


class TutorialPlacement(Model):
    row: Annotated[int, Field(ge=1, le=8)]
    column: Annotated[int, Field(ge=1, le=5)]
    offsetTop: Annotated[int, Field(ge=0, le=400)] = 0


class TutorialLeadIn(Model):
    row: Annotated[int, Field(ge=1, le=8)]
    column: Annotated[int, Field(ge=1, le=6)] = 1
    columnSpan: Annotated[int, Field(ge=1, le=6)] | None = None
    paragraphs: list[str]


class ProofConversion(Model):
    afterId: Identifier
    label: str
    inputLabel: str
    outputLabel: str


class TutorialPage(Model):
    title: str
    columns: Literal[2, 4, 6] | None = None
    paragraphs: list[str]
    visibleIds: list[Identifier]
    flipIds: list[Identifier]
    afterFlipText: str | None = None
    buttonLabel: str
    leadIn: TutorialLeadIn | None = None
    cardPositions: dict[Identifier, TutorialPlacement] = Field(default_factory=dict)
    conversion: ProofConversion | None = None

    @field_validator("afterFlipText", mode="before")
    @classmethod
    def join_after_flip_paragraphs(cls, value: object) -> object:
        if isinstance(value, list) and all(isinstance(line, str) for line in value):
            return "\n\n".join(value)
        return value


class TutorialEdge(Model):
    fromId: Identifier
    toId: Identifier
    relation: Literal["type", "implication", "application"] = "type"
    labelCardId: Identifier | None = None


class TutorialQuestion(Model):
    prompt: str = Field(min_length=1)
    choices: list[str] = Field(min_length=2)
    answer: str
    explanation: str = Field(min_length=1)
    reviewCardId: Identifier
    reviewParagraph: Annotated[int, Field(ge=1)] | None = None


class Tutorial(Model):
    questions: list[TutorialQuestion] = Field(default_factory=list)
    title: str = ""
    columns: Literal[2, 4, 6] = 4
    diagramLabel: str = "类型关系图，箭头指向对象所属的类型"
    universeLabel: str | None = None
    cards: list[TutorialCard]
    edges: list[TutorialEdge]
    pages: list[TutorialPage]
    nextLevelId: Identifier | None = None


class Level(Model):
    id: Identifier
    title: str
    kind: Literal["markdown", "tree", "code", "tutorial"] = "markdown"
    markdownFile: str | None = None
    tree: TreeExercise | None = None
    code: CodeExercise | None = None
    tutorial: Tutorial | None = None
    introduction: Tutorial | None = None
    contexts: list[Context] = Field(default_factory=list)
    modules: list[GameModule] = Field(default_factory=list)


class InstallMethodRequest(ProofStep):
    steps: Annotated[list[ProofStep], Field(max_length=31)] = Field(default_factory=list)


class ControlledCodeRequest(Model):
    source: Annotated[str, Field(max_length=10000)]
    referenceSteps: Annotated[list[ProofStep], Field(max_length=32)] = Field(default_factory=list)


class ReferenceTreeRequest(Model):
    steps: Annotated[list[ProofStep], Field(max_length=32)]


class AtlasEntry(Model):
    id: Identifier
    label: str
    visualTypeKey: Identifier


class AtlasGroup(Model):
    id: Identifier
    label: str
    visualTypeKey: Identifier
    entries: list[AtlasEntry]


class Atlas(Model):
    groups: list[AtlasGroup]


Color = Annotated[str, Field(pattern=r"^#[0-9A-Fa-f]{6}$")]


class InterfaceColors(Model):
    surface: Color
    text: Color
    border: Color


class Colors(Model):
    typeColors: dict[str, Color]
    categoryColors: dict[str, Color]
    interface: InterfaceColors


class CheckRequest(Model):
    levelId: Identifier
    moduleId: Identifier


class Position(Model):
    line: int
    column: int


class Diagnostic(Model):
    severity: Literal["trace", "info", "warning", "error"]
    data: str
    pos: Position
    endPos: Position | None = None


class CheckResult(Model):
    levelId: str
    moduleId: str
    contextId: str
    target: str
    ok: bool
    inferredType: str | None
    diagnostics: list[Diagnostic]


class ErrorDetail(Model):
    code: str
    message: str


class ErrorResponse(Model):
    error: ErrorDetail

