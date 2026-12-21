"""Portable application examples. Supply only a fresh disposable service."""

import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch as substitute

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

    def test_incremental_pages_and_history(self):
        types = json.loads((ROOT / "manifest.json").read_text(encoding="utf8"))["recordTypes"]
        fixtures = json.loads((ROOT / "examples.json").read_text(encoding="utf8"))
        sdk = TupaClient(self.api.origin.geturl(), self.api.token, self.zone, types)
        kind = types[0]
        other = "example.omitted"
        while other in types:
            other += "x"
        with self.assertRaises(ValueError):
            sdk.push([{"op": new_id(), "id": new_id(), "type": other, "patch": {}}])
        self.api.create(other, {"text": "unselected type"})
        record_id, create_op, edit_op = new_id(), new_id(), new_id()
        create = {"id": record_id, "op": create_op, "type": kind, "patch": fixtures[kind]}
        change = {"id": record_id, "op": edit_op, "type": kind, "patch": {"localMarker": 1}}
        with self.assertRaises(TupaError) as partial:
            sdk.push([create, {**change, "source": "forbidden-change"}])
        self.assertEqual((partial.exception.status, partial.exception.failed_index), (409, 1))
        self.assertEqual(sdk.get(record_id)["payload"], fixtures[kind])
        change["op"] = edit_op = new_id()
        batch = [create, change]
        saved = sdk.push(batch)
        self.assertEqual(sdk.push(batch), saved)
        original, changed = saved["items"]
        self.assertEqual(changed["payload"], {**fixtures[kind], "localMarker": 1})
        first, = sdk.pull_pages(limit=1, max_pages=1)
        self.assertEqual(first["items"], [])
        self.assertTrue(first["hasMore"])
        pages = list(sdk.pull_pages(first["cursor"], limit=1))
        self.assertEqual([page["items"][0]["record"] for page in pages], [original, changed])
        self.assertFalse(pages[-1]["hasMore"])
        cursor = pages[-1]["cursor"]
        self.assertEqual(sdk.pull(cursor), {"zoneId": self.zone, "items": [], "cursor": cursor, "hasMore": False})
        delete_op, restore_op = new_id(), new_id()
        deleted = sdk.delete(changed, op=delete_op, expected_op=edit_op)
        with self.assertRaises(TupaError) as stale:
            sdk.restore(deleted, op=new_id(), expected_op=edit_op)
        self.assertEqual(stale.exception.status, 409)
        live = sdk.restore(deleted, op=restore_op, expected_op=delete_op)
        self.assertFalse(live["deleted"])
        self.assertEqual(sdk.restore(deleted, op=restore_op, expected_op=delete_op), live)
        self.assertEqual([item["record"] for item in sdk.pull(cursor)["items"]], [deleted, live])
        history = sdk.history(record_id)
        self.assertEqual([item["record"] for item in history["items"]], [live, deleted, changed, original])
        self.assertIsNone(history["next"])
        self.assertEqual(sdk.history(record_id, offset=2)["items"], history["items"][2:])
        for _ in range(3):
            sdk.push([{"id": record_id, "op": new_id(), "type": kind, "patch": {"localMarker": i}}
                      for i in range(8)])
        recent = sdk.history(record_id)
        self.assertEqual(recent["next"], 25)
        older = sdk.history(record_id, offset=recent["next"])
        self.assertIsNone(older["next"])
        self.assertEqual(older["items"], history["items"][1:])
        self.assertGreater(recent["items"][-1]["seq"], older["items"][0]["seq"])
        with self.assertRaises(ValueError):
            sdk.restore(live, op=new_id())
        with self.assertRaises(ValueError):
            sdk.pull(True)
        with self.assertRaises(ValueError):
            sdk.history("../me")

        row = {"seq": 4, "record": live}
        base = {"zoneId": self.zone, "cursor": 4, "hasMore": False, "items": [row]}
        for change in ({"zoneId": new_id()}, {"cursor": 9}, {"cursor": True},
                       {"items": [row, row]}, {"items": [], "hasMore": True},
                       {"items": [{**row, "record": {**live, "zoneId": new_id()}}]}):
            with substitute.object(sdk, "_request", return_value={**base, **change}):
                with self.assertRaises(TupaError) as invalid:
                    sdk.pull(3)
                self.assertEqual(invalid.exception.status, 0)
        with substitute.object(sdk, "_request", return_value={"items": []}):
            with self.assertRaises(TupaError):
                sdk.push(batch)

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
