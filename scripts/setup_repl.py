"""Fetch and build the exact upstream revision; requires git, elan and network."""

import json
from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    lock = json.loads((ROOT / "lean" / "repl-version.json").read_text())
    directory = ROOT / "lean" / "repl"
    if not directory.exists():
        subprocess.run(
            ["git", "clone", "--depth", "1", "--branch", lock["tag"], lock["repository"], str(directory)],
            check=True,
        )
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=directory, text=True).strip()
    toolchain = (directory / "lean-toolchain").read_text().strip()
    if revision != lock["commit"] or toolchain != lock["toolchain"]:
        raise SystemExit("REPL revision/toolchain differs from lock; refusing to build.")
    changed = subprocess.check_output(["git", "status", "--porcelain"], cwd=directory, text=True)
    if changed.strip():
        raise SystemExit("REPL source has local changes; refusing to build.")
    subprocess.run(["elan", "toolchain", "install", lock["toolchain"]], check=True)
    subprocess.run(["lake", f"+{lock['toolchain']}", "build", "repl"], cwd=directory, check=True)
    print(f"Built REPL {revision} for {toolchain}")


if __name__ == "__main__":
    main()

