"""Transport/configuration schemas, never a Lean type checker."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field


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
    operation: Literal["apply", "exact"] | None = None
    expression: Identifier | None = None
    codeExamples: list[str] = Field(default_factory=list)


class Goal(Model):
    id: Identifier
    expression: str


class TreeExplanation(Model):
    methodId: Identifier
    arguments: list[Identifier] = Field(min_length=1, max_length=2)
    goal: str
    text: str = Field(min_length=1)


class TreeExercise(Model):
    hints: list[str] = Field(default_factory=list)
    explanations: list[TreeExplanation] = Field(default_factory=list)
    nextLabel: str | None = None
    prompt: str
    contextId: Identifier
    rootGoal: Goal
    methods: list[ProofMethod]
    engine: Literal["lean"] | None = None
    goalVisualTypeKey: Identifier | None = None
    nextLevelId: Identifier | None = None


class CodeExercise(Model):
    prompt: str
    contextId: Identifier | None = None
    starterCode: str = ""
    allowedMethods: list[ProofMethod]
    referenceLevelId: Identifier | None = None
    engine: Literal["lean"] | None = None


class TutorialCard(GameModule):
    front: str
    row: Annotated[int, Field(ge=2, le=8)]
    column: Annotated[int, Field(ge=1, le=3)]
    examples: str = ""
    note: str = ""


class TutorialPage(Model):
    title: str
    paragraphs: list[str]
    visibleIds: list[Identifier]
    flipIds: list[Identifier]
    buttonLabel: str


class TutorialEdge(Model):
    fromId: Identifier
    toId: Identifier


class Tutorial(Model):
    universeLabel: str
    cards: list[TutorialCard]
    edges: list[TutorialEdge]
    pages: list[TutorialPage]
    nextLevelId: Identifier


class Level(Model):
    id: Identifier
    title: str
    kind: Literal["markdown", "tree", "code", "tutorial"] = "markdown"
    markdownFile: str | None = None
    tree: TreeExercise | None = None
    code: CodeExercise | None = None
    tutorial: Tutorial | None = None
    contexts: list[Context] = Field(default_factory=list)
    modules: list[GameModule] = Field(default_factory=list)


class ProofStep(Model):
    targetId: Identifier
    methodId: Identifier
    arguments: Annotated[list[Identifier], Field(max_length=2)] = Field(default_factory=list)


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

