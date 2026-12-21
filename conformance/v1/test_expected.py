"""Conditional edits for ordinary records and replay of accepted updates."""

from wire import Case


class ConditionalWrites(Case):
    def test_stale_patch(self):
        initial = self.note()
        path = "records/" + initial["id"]
        newer = self.api.call("PATCH", path, {"patch": {"title": "Edited"}})
        patch = {"patch": {"title": "Imported"}, "expected": initial["updatedAt"]}
        failure = self.api.call("PATCH", path, patch, 409)
        self.assertEqual(failure["error"], "revision_conflict")
        self.assertEqual(self.api.get(path), newer)
        patch["expected"] = newer["updatedAt"]
        current = self.api.call("PATCH", path, patch)
        self.assertEqual(current["payload"], {"title": "Imported", "content": "Entry"})
        self.assertGreater(current["updatedAt"], newer["updatedAt"])

    def test_sync_retry(self):
        initial = self.api.create("tupa.event", {"title": "Train", "start": "2026-12-23T00:00:00Z"})
        change = {"id": initial["id"], "expected": initial["updatedAt"],
                  "op": "01900000-0000-7000-8000-000000000001", "patch": {"title": "New train"}}

        def send(item, status=200):
            return self.api.post("sync", {"operations": [item]}, status)

        receipt = send(change)
        path = "records/" + initial["id"]
        deleted = self.api.delete(path, 200)
        self.assertEqual(send(change), receipt)
        send({**change, "patch": {"title": "Different"}}, 409)
        rejected = send({**change, "op": "01900000-0000-7000-8000-000000000002",
                         "expected": receipt["items"][0]["updatedAt"], "deleted": False}, 409)
        self.assertEqual(rejected["error"], "revision_conflict")
        self.assertEqual(self.api.get(path), deleted)
        self.assertTrue(deleted["deleted"])

    def test_late_field(self):
        key = "01900000-0000-7000-8000-00000000000"
        initial = self.api.create("tupa.note", {"title": "T", "content": "A"}, op=key+"1")
        path = "records/" + initial["id"]
        guarded = {"expected": initial["updatedAt"], "expectedOp": key+"1", "op": key+"2",
                   "patch": {"extra": "overwrite"}}
        self.api.call("PATCH", path, {"expectedOp": key+"1", "patch": {"extra": "x"}}, 400)
        older = self.api.call("PATCH", path, {"op": key+"3", "patch": {"extra": "local"},
                              "clock": "1718712000000-000001-"+key+"4"})
        self.assertEqual(initial["updatedAt"], older["updatedAt"])
        self.api.call("PATCH", path, guarded, 409)
        self.assertEqual(self.api.get(path)["payload"]["extra"], "local")
        guarded["expectedOp"] = key+"3"
        saved = self.api.call("PATCH", path, guarded)
        self.assertEqual(saved["payload"]["extra"], "overwrite")
        self.assertEqual(self.api.call("PATCH", path, guarded), saved)
