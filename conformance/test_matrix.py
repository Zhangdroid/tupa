"""Offline integration tests for the portable matrix command."""

import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
import zipfile


FAULT = "test_sync_faults.SyncFaults.test_replay"
ORDINARY = "test_data.Records.test_creation"
DATA = {"protocol": 1, "suite": "a" * 64, "ok": True, "scale": 0,
        "passed": [FAULT, ORDINARY], "failed": [], "metrics": {}}


class Matrix(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        shutil.copyfile(Path(__file__).with_name("matrix.py"), self.root / "matrix.py")
        self.save("base", DATA)
        self.save("same", DATA)

    def save(self, name, data):
        (self.root / name).write_text(json.dumps(data), encoding="utf-8")

    def invoke(self, *args, status=0):
        result = subprocess.run([sys.executable, "-I", "-B", "matrix.py", *args],
                                cwd=self.root, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, status, result.stderr + result.stdout)
        self.assertNotIn("secret_marker", result.stdout + result.stderr)
        return result.stdout

    def test_cross_version_matrix_does_not_compare_across_different_suites(self):
        second = {**DATA, "protocol": 2, "suite": "b" * 64, "scale": 100,
                  "passed": [ORDINARY], "private": "secret_marker"}
        self.save("next", second)
        args = ["--pair", "old", "base", "same", "--pair", "current", "next", "next"]
        data = json.loads(self.invoke(*args))
        self.assertTrue(data["ok"])
        self.assertEqual([row["protocol"] for row in data["pairs"]], [1, 2])
        self.assertEqual([row["faults"]["expected"] for row in data["pairs"]], [1, 0])
        markdown = self.invoke(*args, "--format", "markdown")
        self.assertIn("1/1", markdown)
        self.assertIn("n/a", markdown)
        uncovered = json.loads(self.invoke(*args, "--require-faults", status=1))
        self.assertIn("no_fault_coverage", uncovered["pairs"][1]["issues"])
        crossed = json.loads(self.invoke("--pair", "mixed", "base", "next", status=1))["pairs"][0]
        self.assertEqual(crossed["state"], "incomparable")
        self.assertEqual(crossed["issues"], ["different_protocol", "different_suite", "different_scale"])
        self.assertNotIn("metrics", crossed)

    def test_failed_missing_and_extra_cases_are_distinct(self):
        self.save("regressed", {**DATA, "ok": False, "passed": ["other.test"], "failed": [FAULT]})
        row = json.loads(self.invoke("--pair", "x", "base", "regressed", status=1))["pairs"][0]
        self.assertEqual(row["cases"]["failed"], [FAULT])
        self.assertEqual(row["cases"]["extra"], ["other.test"])
        self.assertEqual(row["cases"]["missing"], [ORDINARY])
        self.assertEqual(row["faults"]["failed"], [FAULT])
        self.assertEqual(row["faults"]["missing"], [])
        self.assertIn("invalid_baseline", self.invoke("--pair", "x", "regressed", "base", status=1))

    def test_performance_thresholds_and_missing_measurements(self):
        quality = {"recallAt10": 1, "returnedPrecisionAt10": 0.9}
        a = {"cityP95Ms": 10, "writeAndIndexMs": 100, "en": quality, "zh": quality}
        b = {**a, "cityP95Ms": 12, "zh": {**quality, "recallAt10": 0.75}, "debug": "secret_marker"}
        self.save("a", {**DATA, "metrics": a})
        self.save("b", {**DATA, "metrics": b})
        args = ["--pair", "target", "a", "b"]
        data = json.loads(self.invoke(*args))["pairs"][0]
        self.assertEqual(data["metrics"][0]["percent"], 20)
        self.assertEqual(data["metrics"][0]["delta"], 2)
        self.invoke(*args, "--max-slowdown-percent", "20", "--max-quality-drop", "0.25")
        bad = self.invoke(*args, "--max-slowdown-percent", "19", "--max-quality-drop", "0.2", status=1)
        self.assertIn("regression.cityP95Ms", bad)
        self.assertIn("regression.zh.recallAt10", bad)
        self.save("b", {**DATA, "metrics": {**b, "cityP95Ms": 0}})
        self.assertIn("unmeasured.cityP95Ms",
                      self.invoke("--pair", "zero", "b", "a", "--max-slowdown-percent", "10", status=1))
        self.assertIn("unmeasured.writeAndIndexMs",
                      self.invoke("--pair", "empty", "base", "same", "--max-slowdown-percent", "10", status=1))

    def test_frozen_baseline_validates_content_without_executing_it(self):
        files = {"run.py": b'raise Exception("secret_marker")', "wire.py": b"", "snapshot.json": b"{}"}
        digest = hashlib.sha256()
        for name, body in sorted(files.items()):
            digest.update(name.encode() + b"\0" + body + b"\0")
        baseline = {**DATA, "suite": digest.hexdigest()}
        self.save("candidate", baseline)
        args = ["--pair", "zip", "frozen.zip", "candidate"]
        for changed, documented in ((False, False), (False, True), (True, True)):
            with zipfile.ZipFile(self.root / "frozen.zip", "w") as bundle:
                for name, body in files.items():
                    bundle.writestr("v1/" + name, body + (b"x" if changed else b""))
                if documented:
                    bundle.writestr("v1/PROTOCOL.md", "Example secret_marker")
                bundle.writestr("v1/baseline.json", json.dumps(baseline))
            self.invoke(*args, status=int(changed))

    def test_bad_input_cannot_mask_a_second_result_or_leak_raw_values(self):
        self.save("bad", {**DATA, "passed": [FAULT, FAULT]})
        self.save("malformed", {**DATA, "metrics": {"cityP95Ms": float("nan")}})
        (self.root / "empty").write_text("secret_marker", encoding="utf-8")
        args = []
        for name in ("bad", "malformed", "absent", "empty", "same"):
            args.extend(["--pair", name, "base", name])
        result = json.loads(self.invoke(*args, status=1))
        self.assertEqual([r["state"] for r in result["pairs"]], ["invalid"] * 4 + ["passed"])
        self.invoke(*args, "--pair", "same", "base", "same", status=2)
        self.invoke(*args, "--max-quality-drop", "NaN", status=2)


if __name__ == "__main__":
    unittest.main()
