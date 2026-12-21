"""Portable application examples. Supply only a fresh disposable service."""

import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from wire import Case
from tupa_client import TupaClient, TupaError, new_id


class Application(Case):
    def test_python_client(self):
        origin = self.api.origin.geturl()
        types = json.loads((ROOT / "manifest.json").read_text(encoding="utf8"))["recordTypes"]
        fixtures = json.loads((ROOT / "examples.json").read_text(encoding="utf8"))
        sdk = TupaClient(origin, self.api.token, self.zone, types)
        other = TupaClient(origin, self.other.token, self.zone, types)
        for invalid in ("http://example.test", "https://key@example.test",
                        "https://example.test/path", "https://example.test?secret"):
            with self.assertRaises(ValueError):
                TupaClient(invalid, self.api.token, self.zone, types)
        with self.assertRaises(ValueError):
            TupaClient(origin, "proposal_" + self.api.token, self.zone, types)
        with self.assertRaises(ValueError):
            sdk.get("../me")
        with self.assertRaises(ValueError):
            sdk.page("*")
        for kind in types:
            with self.subTest(kind=kind):
                record_id, create_op, edit_op, delete_op = (new_id() for _ in range(4))
                sample = {**fixtures[kind], "sampleNumbers": [1.0, True]}
                original = sdk.create(kind, sample, record_id=record_id, op=create_op)
                self.assertEqual(original, sdk.create(kind, sample,
                                                       record_id=record_id, op=create_op))
                self.assertEqual(sdk.get(record_id), original)
                self.assertEqual(sdk.page(kind, limit=1)["items"], [original])
                with self.assertRaises(TupaError) as denied:
                    other.get(record_id)
                self.assertEqual(denied.exception.status, 404)
                patch = {"sandboxMarker": "Updated sample"}
                changed = sdk.update(original, patch, op=edit_op, expected_op=create_op)
                self.assertEqual(changed["payload"], {**sample, **patch})
                self.assertEqual(sdk.update(original, patch, op=edit_op, expected_op=create_op), changed)
                with self.assertRaises(TupaError) as stale:
                    sdk.update(original, patch, op=new_id(), expected_op=create_op)
                self.assertEqual(stale.exception.status, 409)
                deleted = sdk.delete(changed, op=delete_op, expected_op=edit_op)
                self.assertTrue(deleted["deleted"])
                self.assertEqual(sdk.delete(changed, op=delete_op, expected_op=edit_op), deleted)
                self.assertEqual(sdk.get(record_id), deleted)
                self.assertEqual(sdk.page(kind)["items"], [])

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
