"""Run the tree/code browser fixtures separately from the playable catalog."""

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
        for name in ("level_01.json", "introductions/level_01.md"):
            (site / "levels" / name).symlink_to(root / "levels" / name)
        main.ROOT = site
        uvicorn.run(main.app, host="127.0.0.1", port=8001)
