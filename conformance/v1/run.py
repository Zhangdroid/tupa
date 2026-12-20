"""Run this directory against one fresh, disposable Tupa v1 installation."""

import argparse
import hashlib
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from wire import Case


class Report(unittest.TextTestResult):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.passed = []

    def addSuccess(self, test):
        super().addSuccess(test)
        self.passed.append(test.id())


def fingerprint():
    checksum = hashlib.sha256()
    for path in sorted(ROOT.iterdir()):
        if path.suffix == ".py" or path.name == "snapshot.json":
            checksum.update(path.name.encode() + b"\0")
            checksum.update(path.read_text(encoding="utf8").encode() + b"\0")
    return checksum.hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--scale", type=int, default=0, help="Extra seeded distractors for the city case")
    settings = parser.parse_args()
    if settings.scale < 0:
        parser.error("Scale must be nonnegative")
    Case.scale = settings.scale
    Case.metrics = {}
    suite = unittest.defaultTestLoader.discover(str(ROOT))
    count = suite.countTestCases()
    if not count or unittest.defaultTestLoader.errors:
        raise SystemExit("Could not collect conformance cases")
    version = fingerprint()
    Case.provision()
    result = unittest.TextTestRunner(verbosity=2, resultclass=Report).run(suite)
    failed = result.failures + result.errors + result.skipped + result.expectedFailures
    ok = result.wasSuccessful() and not failed and len(result.passed) == count
    print(json.dumps({"protocol": 1, "suite": version, "scale": settings.scale,
                      "metrics": Case.metrics, "ok": ok, "passed": sorted(result.passed),
                      "failed": [case.id() for case, _ in failed] +
                                [case.id() for case in result.unexpectedSuccesses]}))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
