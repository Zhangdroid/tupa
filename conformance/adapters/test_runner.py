"""Runner and disposable reference bridge tests. No repository dependencies."""

import json
import os
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
import run


class AdapterRunner(unittest.TestCase):
    def invoke(self, suite, *command):
        result = subprocess.run([sys.executable, "-I", "-B", ROOT / "run.py", "--suite", suite,
                                 "--", sys.executable, "-I", "-B", *command],
                                env=dict(os.environ, TUPA_SECRET="sensitive_marker"),
                                timeout=15, capture_output=True)
        self.assertEqual(result.stderr, b"")
        self.assertNotIn(b"sensitive_marker", result.stdout)
        report = json.loads(result.stdout)
        self.assertEqual(result.returncode, 0 if report["ok"] else 1)
        return report

    def test_frozen_cases(self):
        for suite in ("sqlite", "objects"):
            with self.subTest(suite=suite):
                data = json.loads((ROOT / (suite + ".json")).read_text(encoding="utf8"))
                report = self.invoke(suite, ROOT / "reference.py")
                self.assertTrue(report["ok"])
                self.assertEqual(report["passed"], [step["id"] for step in data["cases"]])
                self.assertEqual(report["failed"], [])
                self.assertEqual(report["protocol"], data["protocol"])

    def test_wrong_results_have_stable_case_ids(self):
        report = self.invoke("objects", "-c", """
import json,os,sys
r=json.load(sys.stdin)
assert 'TUPA_SECRET' not in os.environ
assert not os.listdir('.')
assert all(set(c)=={'method','args'} for c in r['operations'])
print(json.dumps(dict(version=1,protocol=r['protocol'],
                      results=[dict(ok=True,value=None) for _ in r['operations']])))
""")
        self.assertFalse(report["ok"])
        self.assertIn("missing", report["passed"])
        self.assertIn("empty_not_missing", report["failed"])
        self.assertIn("complete_binary", report["failed"])
        self.assertNotIn("error", report)

    def test_broken_transport_never_reports_provider_text(self):
        for script in ("print('sensitive_marker')",
                       "raise RuntimeError('sensitive_marker')",
                       """print('{"protocol":"tupa.objects.v1","version":1,"results":[]}')"""):
            report = self.invoke("objects", "-c", script)
            self.assertFalse(report["ok"])
            self.assertEqual(report["passed"], [])
            self.assertEqual(report["error"], "bridge_failed")

    def test_strict_wire_validation(self):
        with self.assertRaises(ValueError):
            run.decode(b'{"ok":true,"ok":false}')
        self.assertFalse(run.same({"ok": True}, {"ok": 1}))
        self.assertFalse(run.same([{"ok": False}], [{"ok": False, "message": "detail"}]))
        self.assertFalse(run.same(["a", "b"], ["b", "a"]))
        self.assertTrue(run.same([1, 0.5], [1.0, 0.5]))
        with self.assertRaises(subprocess.TimeoutExpired):
            run.replay([sys.executable, "-I", "-c", "import time; time.sleep(2)"], {}, timeout=0.05)


if __name__ == "__main__":
    unittest.main()
