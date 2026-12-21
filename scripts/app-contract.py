"""Portable application examples. Supply only a fresh disposable service."""

import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from wire import Case


class Application(Case):
    def test_record_lifecycle(self):
        examples = json.loads((ROOT / "examples.json").read_text(encoding="utf8"))
        types = json.loads((ROOT / "manifest.json").read_text(encoding="utf8"))["recordTypes"]
        self.assertTrue(types)
        self.assertCountEqual(examples, types)
        for kind in types:
            with self.subTest(kind=kind):
                record = self.api.create(kind, examples[kind])
                self.assertEqual(record["type"], kind)
                self.assertEqual(record["payload"], examples[kind])
                path = "records/" + record["id"]
                self.assertEqual(self.api.get(path), record)
                self.other.in_zone(self.zone).get(path, 404)
                self.api.delete(path, 200)
                self.assertTrue(self.api.get(path)["deleted"])


if __name__ == "__main__":
    Case.provision()
    unittest.main()
