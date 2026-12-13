"""Print actual results and timings; no fallback or sample result generation."""

from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.lean_interface import ROOT, LeanInterface
from backend.level_loader import load_levels
from backend.logic_adapter import LogicAdapter
from backend.models import CheckRequest


def main() -> None:
    levels = load_levels(ROOT / "tests" / "fixtures")
    adapter = LogicAdapter(levels, LeanInterface())
    for level in levels.values():
        for module in level.modules:
            start = time.perf_counter()
            result = adapter.check(CheckRequest(levelId=level.id, moduleId=module.id))
            print(result.model_dump_json())
            print(f"Elapsed: {time.perf_counter() - start:.3f}s", file=sys.stderr)
            if not result.ok:
                raise SystemExit(1)


if __name__ == "__main__":
    main()

