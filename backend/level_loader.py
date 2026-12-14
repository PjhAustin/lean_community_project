"""Read server-owned JSON, rejecting duplicate IDs and broken context links."""

from pathlib import Path

from backend.models import Level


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
            cards = {card.id: card for card in tutorial.cards}
            if len(cards) != len(tutorial.cards) or "universe" in cards:
                raise ValueError("Duplicate tutorial card ID")
            for page in tutorial.pages:
                if not set(page.visibleIds) <= cards.keys() or not set(page.flipIds) <= set(page.visibleIds) or len(set(page.flipIds)) != len(page.flipIds):
                    raise ValueError("Invalid tutorial page references")
            for card in tutorial.cards:
                if card.contextId not in {context.id for context in level.contexts}:
                    raise ValueError("Missing tutorial Lean context")
                if card.category not in ("type", "term"):
                    raise ValueError("Unsupported tutorial card category")
                if card.category == "term" and (card.colorSourceId not in cards or cards[card.colorSourceId].category != "type"):
                    raise ValueError("Missing tutorial term color source")
            if any(edge.fromId not in cards or edge.toId not in {*cards, "universe"} for edge in tutorial.edges):
                raise ValueError("Invalid tutorial diagram edge")
        elif level.tutorial is not None:
            raise ValueError("Tutorial configuration does not match kind")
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
                tactics = {m.id for m in methods if m.kind == "tactic"}
                terms = {m.id for m in methods if m.kind == "term"}
                for rule in exercise.explanations:
                    if rule.methodId not in tactics or not terms.issuperset(rule.arguments):
                        raise ValueError(f"Unknown method or term in {level.id} explanation")
                names = {b.name for c in level.contexts if c.id == exercise.contextId for b in c.bindings}
                for method in methods:
                    if method.kind == "tactic" and (method.operation is None or method.expression is not None):
                        raise ValueError("Tree tactic requires a supported operation")
                    if method.kind == "term" and (method.expression not in names or method.operation is not None):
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
        if level.tutorial and level.tutorial.nextLevelId not in levels:
            raise ValueError("Missing tutorial next level")
        if level.code and level.code.referenceLevelId:
            source = levels.get(level.code.referenceLevelId)
            if source is None or source.kind != "tree" or source.tree is None or source.tree.engine != "lean":
                raise ValueError("Code reference must be a real Lean tree level")
        if level.tree and level.tree.nextLevelId:
            target = levels.get(level.tree.nextLevelId)
            if target is None or target.code is None or target.code.referenceLevelId != level.id:
                raise ValueError("Tree next level must reference this tree")
    return levels

