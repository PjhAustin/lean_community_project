import json
from pathlib import Path
import tempfile
import unittest

from backend.catalog import load_catalog


class CatalogTests(unittest.TestCase):
    def test_invalid_graphs_and_status_are_rejected(self):
        variants = [
            ([{"id": "a", "title": "A", "prerequisites": ["a"]}], []),
            ([{"id": "a", "title": "A", "prerequisites": ["missing"]}], []),
            ([{"id": "a", "title": "A", "prerequisites": []}], ["missing"]),
            ([{"id": "a", "title": "A", "prerequisites": []}] * 2, []),
        ]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "catalog.json"
            for nodes, completed in variants:
                with self.subTest(nodes=nodes, completed=completed):
                    path.write_text(json.dumps({"chapters": [{"id": "chapter", "title": "C", "description": "", "nodes": nodes}], "completedLevelIds": completed}))
                    with self.assertRaises(ValueError):
                        load_catalog(path, {"a"})
