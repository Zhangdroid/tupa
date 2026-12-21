"""Wire-level checks reusable before and after a host-controlled restore."""

import hashlib

from wire import Case


ORIGINAL = bytes(range(256)) * 5


def checkpoint(api):
    fingerprint = hashlib.sha256(ORIGINAL).hexdigest()
    api.call("PUT", "assets/" + fingerprint, ORIGINAL, 201)
    file = api.create("tupa.file", {"title": "Recovery canary", "assetId": fingerprint})
    note = api.create("tupa.note", {"title": "Archive", "content": "Historical"})
    path = "records/" + note["id"]
    api.call("PATCH", path, {"patch": {"content": "Checkpoint"}})
    api.delete(path, 200)
    return {"feed": api.get("sync"), "file": file, "path": path, "hash": fingerprint,
            "history": api.get(path + "/history")["items"]}


def verify_checkpoint(test, api, saved):
    test.assertEqual(api.get("sync"), saved["feed"])
    test.assertEqual(api.get("assets/" + saved["hash"]), ORIGINAL)
    test.assertEqual(api.get("records/" + saved["file"]["id"]), saved["file"])
    test.assertEqual(api.get(saved["path"] + "/history")["items"], saved["history"])
    test.assertEqual(len(saved["history"]), 3)
    test.assertTrue(api.get(saved["path"])["deleted"])
    test.assertEqual(api.get("search?q=Checkpoint")["items"], [])
    new = api.create("tupa.note", {"title": "Post-recovery", "content": "New entry"})
    delta = api.get("sync?cursor=" + str(saved["feed"]["cursor"]))
    test.assertEqual([item["record"] for item in delta["items"]], [new])


class RecoveryCheckpoint(Case):
    def test_resume_with_fresh_client(self):
        saved = checkpoint(self.api)
        # A replacement service can exercise the same assertions after its own
        # host restores a checkpoint. The suite itself never controls a host.
        verify_checkpoint(self, self.owner.in_zone(self.zone), saved)
