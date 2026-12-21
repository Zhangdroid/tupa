"""Two independent v1 sessions, one zone, two generations of mutation shapes."""

from wire import Case


def uid(n):
    return f"01906000-0000-7000-8000-{n:012x}"


def clock(step, device):
    return f"1718712000000-{step:06d}-{uid(device)}"


def legacy(step, **fields):
    # Frozen queue defaults from a73d295, before expectedOp and reminderV1.
    return {"id": uid(1), "op": uid(100 + step), "clock": clock(step, 2),
            "patch": {}, "unset": [], **fields}


def guarded(step, base, last, **fields):
    return {"id": base["id"], "op": uid(200 + step), "clock": clock(step, 3),
            "expected": base["updatedAt"], "expectedOp": last["op"], **fields}


def push(api, change, status=200):
    return api.post("sync", {"operations": [change]}, status)


class MixedClients(Case):
    def setUp(self):
        super().setUp()
        credentials = self.public.post("auth/login", self.login)
        device = self.public.as_token(credentials["accessToken"])
        self.addCleanup(device.post, "auth/logout", {}, 204)
        self.earlier = device.in_zone(self.zone)

    def drain(self, api, cursor, limit):
        events = []
        for _ in range(16):
            page = api.get(f"sync?cursor={cursor}&limit={limit}")
            self.assertEqual(page["zoneId"], self.zone)
            self.assertLessEqual(len(page["items"]), limit)
            for entry in page["items"]:
                self.assertGreater(entry["seq"], cursor)
                cursor = entry["seq"]
                record = entry["record"]
                self.assertEqual(record["zoneId"], self.zone)
                self.assertEqual(record["schemaVersion"], 1)
                # The earlier reader rejected extra envelope keys. Additional
                # JSON fields belong inside payload, including reminderV1.
                self.assertEqual(set(record) - {"source"}, {
                    "id", "zoneId", "schemaVersion", "type", "createdAt",
                    "updatedAt", "updatedBy", "clocks", "deleted", "payload"})
                self.assertTrue(all(c <= record["updatedAt"] for c in record["clocks"].values()))
                events.append(record)
            self.assertEqual(page["cursor"], cursor)
            if not page["hasMore"]:
                return events, cursor
        self.fail("Mixed client feed failed to terminate")

    def test_unknown_payload(self):
        due = "2027-01-01T14:00:00.000Z"
        original = legacy(1, type="tupa.reminder", patch={"title": "Call", "due": due})
        initial = push(self.earlier, original)["items"][0]
        _, cursor = self.drain(self.earlier, 0, 1)
        queued = legacy(2, patch={"title": "Call home"})
        details = {"seriesId": uid(4), "originalDue": due, "occurrence": 0, "state": "completed"}
        close = guarded(3, initial, original, patch={"reminderV1": details})
        first = push(self.api, close)
        merged = push(self.earlier, queued)["items"][0]
        self.assertEqual(merged["payload"], {"title": "Call home", "due": due, "reminderV1": details})
        self.assertEqual(merged["updatedAt"], close["clock"])
        self.assertEqual(merged["clocks"]["p:title"], queued["clock"])
        stale = guarded(4, first["items"][0], close, patch={"title": "Replace"})
        conflict = push(self.api, stale, 409)
        self.assertEqual(conflict["error"], "revision_conflict")
        self.assertEqual(conflict["failedIndex"], 0)
        self.assertEqual(push(self.api, close), first)
        reviewed = guarded(5, merged, queued, patch={"title": "Reviewed"})
        final = push(self.api, reviewed)["items"][0]
        self.assertEqual(final["payload"]["reminderV1"], details)
        recent, end = self.drain(self.earlier, cursor, 1)
        self.assertEqual(recent, [first["items"][0], merged, final])
        self.assertEqual(self.drain(self.api, 0, 30), ([initial, *recent], end))

    def test_tombstone_replay(self):
        original = legacy(1, type="tupa.note", patch={"title": "Draft", "content": "A", "tag": "x"})
        initial = push(self.earlier, original)["items"][0]
        local = legacy(2, patch={"content": "B"}, unset=["tag"])
        receipt = push(self.earlier, local)
        saved = receipt["items"][0]
        remove = guarded(3, saved, local, deleted=True)
        deleted = push(self.api, remove)["items"][0]
        self.assertTrue(deleted["deleted"])
        self.assertEqual(push(self.earlier, local), receipt)
        push(self.earlier, {**local, "id": uid(7)}, 409)
        push(self.api, {**remove, "deleted": False}, 409)
        self.assertEqual(self.earlier.get("records/" + uid(1)), deleted)
        unsupported = {**legacy(4, patch={"title": "Unknown"}), "schemaVersion": 2}
        push(self.earlier, unsupported, 400)
        restore = legacy(5, deleted=False)
        restored = push(self.earlier, restore)["items"][0]
        self.assertFalse(restored["deleted"])
        self.assertEqual(restored["payload"], {"title": "Draft", "content": "B"})
        self.assertEqual(restored["clocks"]["p:tag"], local["clock"])
        self.assertEqual(push(self.api, remove)["items"], [deleted])
        events, end = self.drain(self.api, 0, 2)
        self.assertEqual(events, [initial, saved, deleted, restored])
        self.assertEqual(self.drain(self.earlier, 0, 1), (events, end))
        self.assertEqual(self.drain(self.earlier, end, 30), ([], end))
