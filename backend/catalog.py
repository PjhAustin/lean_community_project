"""Read-only chapter/prerequisite metadata, independent of Lean validation."""

from pathlib import Path
from pydantic import Field

from backend.models import Identifier, Model


class LevelNode(Model):
    id: Identifier
    title: str
    prerequisites: list[Identifier] = Field(default_factory=list)
    label: str | None = None
    rightOf: Identifier | None = None


class Chapter(Model):
    id: Identifier
    title: str
    description: str
    nodes: list[LevelNode]


class Catalog(Model):
    unlockAll: bool = False
    chapters: list[Chapter]
    completedLevelIds: list[Identifier] = Field(default_factory=list)


def load_catalog(path: Path, level_ids: set[str]) -> Catalog:
    catalog = Catalog.model_validate_json(path.read_text(encoding="utf-8"))
    if not set(catalog.completedLevelIds) <= level_ids:
        raise ValueError("Unknown completed level")
    chapters = [chapter.id for chapter in catalog.chapters]
    if len(chapters) != len(set(chapters)):
        raise ValueError("Duplicate chapter ID")
    for chapter in catalog.chapters:
        nodes = {node.id: node for node in chapter.nodes}
        if len(nodes) != len(chapter.nodes):
            raise ValueError("Duplicate node ID")
        if not set(nodes) <= level_ids:
            raise ValueError("Unknown level in chapter")
        for node in chapter.nodes:
            if node.rightOf is not None and node.rightOf not in node.prerequisites:
                raise ValueError("Horizontal layout anchor must be a prerequisite")
        visiting: set[str] = set()
        visited: set[str] = set()

        def visit(node_id: str):
            if node_id in visited:
                return
            if node_id not in nodes or node_id in visiting:
                raise ValueError("Missing or cyclic prerequisite")
            visiting.add(node_id)
            prerequisites = nodes[node_id].prerequisites
            if len(prerequisites) != len(set(prerequisites)):
                raise ValueError("Duplicate prerequisite")
            for prerequisite in prerequisites:
                visit(prerequisite)
            visiting.remove(node_id)
            visited.add(node_id)

        for node_id in nodes:
            visit(node_id)
    return catalog
