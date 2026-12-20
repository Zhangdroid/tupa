"""Compare two reports without contacting either installation."""

import json
import sys
from pathlib import Path


def compare(baseline, candidate):
    for field in ("protocol", "suite", "scale"):
        if baseline[field] != candidate[field]:
            raise SystemExit(f"Different {field}. Run the same frozen suite and options on both targets.")
    if not baseline["ok"] or baseline["failed"] or not baseline["passed"]:
        raise SystemExit("Baseline did not pass")
    missing = set(baseline["passed"]) - set(candidate["passed"])
    if not candidate["ok"] or candidate["failed"] or missing:
        raise SystemExit("Failed or missing cases: " + ", ".join(sorted(missing | set(candidate["failed"]))))
    print(f"All {len(baseline['passed'])} baseline cases passed on the candidate.")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: compare.py baseline.json candidate.json")
    compare(*(json.loads(Path(path).read_text(encoding="utf8")) for path in sys.argv[1:]))
