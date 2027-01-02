"""Read server-owned JSON, rejecting duplicate IDs and broken context links."""

from pathlib import Path

from backend.models import Level, Tutorial


def validate_tutorial(tutorial: Tutorial, level: Level) -> None:
    if not tutorial.pages:
        raise ValueError("Tutorial requires pages")
    cards = {card.id: card for card in tutorial.cards}
    if len(cards) != len(tutorial.cards) or "universe" in cards:
        raise ValueError("Duplicate tutorial card ID")
    for page in tutorial.pages:
        if not set(page.visibleIds) <= cards.keys() or not set(page.flipIds) <= set(page.visibleIds) or len(set(page.flipIds)) != len(page.flipIds):
            raise ValueError("Invalid tutorial page references")
        for card_id, position in page.cardPositions.items():
            if card_id not in page.visibleIds or position.column + 1 > tutorial.columns:
                raise ValueError("Invalid tutorial page card placement")
        if page.leadIn and (page.leadIn.column > tutorial.columns or (page.leadIn.columnSpan is not None and page.leadIn.column + page.leadIn.columnSpan - 1 > tutorial.columns)):
            raise ValueError("Invalid tutorial lead-in placement")
        if page.conversion and (page.conversion.afterId not in page.flipIds or cards[page.conversion.afterId].category != "proof"):
            raise ValueError("Conversion must follow a proof card on this page")
    for question in tutorial.questions:
        if (question.answer not in question.choices or len(set(question.choices)) != len(question.choices)
                or any(not choice.strip() for choice in question.choices)):
            raise ValueError("Invalid tutorial question choices or answer")
        matching = [page for page in tutorial.pages if question.reviewCardId in page.flipIds]
        if len(matching) != 1:
            raise ValueError("Review card must identify exactly one tutorial page")
        if question.reviewParagraph and question.reviewParagraph > len(matching[0].paragraphs):
            raise ValueError("Missing tutorial review paragraph")
    for card in tutorial.cards:
        if card.contextId not in {context.id for context in level.contexts}:
            raise ValueError("Missing tutorial Lean context")
        if card.category not in ("type", "term", "proposition", "proof", "operation") or card.column + 1 > tutorial.columns:
            raise ValueError("Unsupported tutorial card category or position")
        if card.category in ("term", "proposition") and (card.colorSourceId not in cards or cards[card.colorSourceId].category != "type"):
            raise ValueError("Missing tutorial term color source")
    targets = set(cards) | ({"universe"} if tutorial.universeLabel else set())
    for edge in tutorial.edges:
        if edge.fromId not in cards or edge.toId not in targets or (edge.labelCardId is not None and edge.labelCardId not in cards):
            raise ValueError("Invalid tutorial diagram edge")



def load_levels(directory: Path) -> dict[str, Level]:
    levels: dict[str, Level] = {}
    for path in sorted(directory.glob("*.json")):
        level = Level.model_validate_json(path.read_text(encoding="utf-8"))
        if level.kind == "markdown":
            if not level.markdownFile or level.tree is not None or level.code is not None:
                raise ValueError("Markdown level requires markdownFile only")
            source = Path(level.markdownFile)
            if source.is_absolute() or ".." in source.parts or source.suffix != ".md":
                raise ValueError("Invalid Markdown content path")
        elif level.markdownFile is not None:
            raise ValueError("Exercise levels cannot contain Markdown lesson configuration")
        if (level.kind == "tree" and level.code is not None) or (level.kind == "code" and level.tree is not None):
            raise ValueError("Exercise kind does not match configuration")
        if level.kind == "tutorial":
            tutorial = level.tutorial
            if tutorial is None or level.tree is not None or level.code is not None or not tutorial.pages:
                raise ValueError("Tutorial requires exclusive page configuration")
            validate_tutorial(tutorial, level)
        elif level.tutorial is not None:
            raise ValueError("Tutorial configuration does not match kind")
        if level.introduction is not None:
            if level.kind != "tree" or level.introduction.nextLevelId is not None:
                raise ValueError("Tree introduction must continue into its own exercise")
            validate_tutorial(level.introduction, level)
        if level.id in levels:
            raise ValueError(f"Duplicate level ID: {level.id}")
        context_ids = [context.id for context in level.contexts]
        exercise = level.tree if level.kind == "tree" else level.code if level.kind == "code" else None
        if exercise is not None:
            external_context = level.kind == "code" and exercise.referenceLevelId is not None
            if not external_context and exercise.contextId not in context_ids:
                raise ValueError("Exercise context is missing")
            methods = exercise.methods if level.kind == "tree" else exercise.allowedMethods
            ids = [method.id for method in methods]
            if len(ids) != len(set(ids)):
                raise ValueError("Duplicate method ID")
            if level.kind == "tree" and exercise.engine == "lean":
                if exercise.goalVisualTypeKey is None:
                    raise ValueError("Live tree requires a visual goal color reference")
                for operation in ("apply", "exact"):
                    if any(step.advance == f"drop_{operation}" for step in exercise.guide) and not any(
                        m.id == operation and m.operation == operation for m in methods
                    ):
                        raise ValueError(f"Proof guide requires the {operation} method")
                tactics = {m.id for m in methods if m.kind == "tactic"}
                terms = {m.id for m in methods if m.kind == "term"}
                advances = [step.advance for step in exercise.guide]
                for term in ("h", "hp"):
                    if f"drop_{term}" in advances and term not in terms:
                        raise ValueError(f"Proof guide requires the {term} term")
                if "drop_hp" in advances:
                    exact = next((m for m in methods if m.operation == "exact"), None)
                    if (not exact or exact.initialArguments != 2
                            or advances[-3:] != ["drop_exact", "drop_h", "drop_hp"]):
                        raise ValueError("Guided exact h hp needs two slots and both drops in order")
                for rule in exercise.explanations:
                    if rule.methodId not in tactics or not terms.issuperset(rule.arguments):
                        raise ValueError(f"Unknown method or term in {level.id} explanation")
                names = {b.name for c in level.contexts if c.id == exercise.contextId for b in c.bindings}
                introduced = {m.introduces for m in methods if m.introduces}
                if len(introduced) != sum(m.operation == "intro" for m in methods):
                    raise ValueError("Each intro needs a distinct registered name")
                if sum(step.advance == "drop_intro" for step in exercise.guide) > len(introduced):
                    raise ValueError("Proof guide requires intro")
                for method in methods:
                    if method.initialArguments > method.maxArguments:
                        raise ValueError("Initial argument count exceeds maximum")
                    if method.operation == "intro":
                        if method.introduces not in terms or method.introduces in names:
                            raise ValueError("intro requires a fresh registered term")
                    elif method.introduces is not None:
                        raise ValueError("Only intro introduces a name")
                    if method.kind == "tactic" and (method.operation is None or method.expression is not None):
                        raise ValueError("Tree tactic requires a supported operation")
                    if method.kind == "term":
                        allowed = {method.id} if method.id in introduced else names
                        if method.operation is not None or method.expression not in allowed:
                            raise ValueError("Tree term must refer to a context binding")
        module_ids = [module.id for module in level.modules]
        if len(context_ids) != len(set(context_ids)) or len(module_ids) != len(set(module_ids)):
            raise ValueError(f"Duplicate context/module ID in {level.id}")
        for context in level.contexts:
            names = [binding.name for binding in context.bindings]
            if len(names) != len(set(names)):
                raise ValueError(f"Duplicate binding in {context.id}")
        for module in level.modules:
            if module.contextId not in context_ids:
                raise ValueError(f"Missing context for {module.id}")
            if module.colorSourceId is not None:
                source = next((m for m in level.modules if m.id == module.colorSourceId), None)
                if source is None or source.category != "type" or source.visualTypeKey is None:
                    raise ValueError(f"Invalid color source for {module.id}")
        levels[level.id] = level
    if not levels:
        raise ValueError("No level configuration found")
    for level in levels.values():
        if level.tutorial and level.tutorial.nextLevelId is not None and level.tutorial.nextLevelId not in levels:
            raise ValueError("Missing tutorial next level")
        if level.code and level.code.referenceLevelId:
            source = levels.get(level.code.referenceLevelId)
            if source is None or source.kind != "tree" or source.tree is None or source.tree.engine != "lean":
                raise ValueError("Code reference must be a real Lean tree level")
        if level.code and level.code.goal and level.code.referenceLevelId:
            raise ValueError("A code exercise must use either a goal or a reference")
        if level.tree and level.tree.nextLevelId and level.tree.practiceLevelId:
            raise ValueError("An exercise cannot have two continuations")
        seen = {level.id}
        current = level.tree or level.code
        while current and current.practiceLevelId:
            practice = levels.get(current.practiceLevelId)
            if not practice or practice.id in seen:
                raise ValueError("Missing or cyclic practice exercise")
            seen.add(practice.id)
            current = practice.tree or practice.code
            if not current or current.engine != "lean" or (practice.code and not practice.code.goal):
                raise ValueError("Practice needs an independent Lean exercise")
        if level.tree and level.tree.nextLevelId:
            target = levels.get(level.tree.nextLevelId)
            if target is None or target.code is None or target.code.referenceLevelId != level.id:
                raise ValueError("Tree next level must reference this tree")
    return levels

