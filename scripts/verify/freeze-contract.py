"""Package the reviewed v1 wire suite and a successful disposable baseline."""

import argparse
import io
import json
from pathlib import Path
import sys
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[2] / "conformance/v1"
sys.path.insert(0, str(ROOT))
import run


def names(suite):
    for case in suite:
        if isinstance(case, unittest.TestSuite):
            yield from names(case)
        else:
            yield case.id()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("report", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    report = json.loads(args.report.read_text(encoding="utf8"))
    loader = unittest.TestLoader()
    collected = sorted(names(loader.discover(str(ROOT))))
    if (loader.errors or not collected or report["protocol"] != 1 or report["ok"] is not True
            or report["failed"] or report["passed"] != collected or report["scale"] != 0
            or report["suite"] != run.fingerprint()):
        raise SystemExit("A complete matching unscaled baseline is required")
    # Never include extra report fields, private environment files or generated caches.
    baseline = {key: report[key] for key in ("protocol", "suite", "scale", "passed", "ok", "failed")}
    baseline["metrics"] = {}
    payload = io.BytesIO()
    with zipfile.ZipFile(payload, "w") as bundle:
        def add(name, data):
            info = zipfile.ZipInfo("v1/" + name)
            info.external_attr = 0o100644 << 16
            bundle.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)

        for file in sorted(ROOT.iterdir()):
            if file.name in ("README.md", "PROTOCOL.md", "snapshot.json") or file.suffix == ".py":
                if file.is_symlink() or not file.is_file():
                    raise SystemExit("Invalid suite file")
                add(file.name, file.read_text(encoding="utf8").encode())
        add("baseline.json", (json.dumps(baseline, indent=2) + "\n").encode())
    with zipfile.ZipFile(payload) as bundle:
        if bundle.testzip() is not None or report["suite"] != run.fingerprint():
            raise SystemExit("Suite changed during packaging")
    with args.destination.open("xb") as output:
        output.write(payload.getvalue())
    print("Frozen v1 bundle verified", len(collected), report["suite"])


if __name__ == "__main__":
    main()
