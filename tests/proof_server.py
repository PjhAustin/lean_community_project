"""Run the tree/code browser fixtures separately from the playable catalog."""

import json
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory

import uvicorn

from backend import main


if __name__ == "__main__":
    root = main.ROOT
    fixture = root / "tests/fixtures/proof"
    with TemporaryDirectory() as tmp:
        site = Path(tmp)
        (site / "frontend").symlink_to(root / "frontend", target_is_directory=True)
        copytree(root / "config", site / "config")
        (site / "config/chapters.json").write_bytes((fixture / "chapters.json").read_bytes())
        copytree(fixture / "levels", site / "levels")
        # Keep the legacy fixture IDs and route the shared tutorial to its proof exercise.
        tutorial = json.loads((root / "levels/level_01_1.json").read_text())
        tutorial["id"] = "level_01"
        tutorial["tutorial"]["nextLevelId"] = "level_02"
        (site / "levels/level_01.json").write_text(json.dumps(tutorial, ensure_ascii=False))
        (site / "levels/introductions/level_01.md").symlink_to(root / "levels/introductions/level_01_1.md")
        main.ROOT = site
        uvicorn.run(main.app, host="127.0.0.1", port=8001)
