import hashlib
import json
from pathlib import Path
from urllib.parse import quote

from wire import Case


def uid(n):
    return f"01905000-0000-7000-8000-{n:012x}"


def edit(step, **fields):
    return {"id": uid(1), "op": uid(step + 10),
            "clock": f"1718712000000-{step:06d}-{uid(2)}", **fields}


class Records(Case):
    def test_envelope_and_payload(self):
        note = self.note()
        self.assertRegex(note["id"], r"^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
        self.assertEqual(note["zoneId"], self.zone)
        self.assertEqual(note["updatedBy"], self.owner.get("me")["id"])
        self.assertEqual(note["schemaVersion"], 1)
        self.assertFalse(note["deleted"])
        self.assertEqual(note["clocks"]["p:title"], note["updatedAt"])
        self.assertEqual(self.api.get("records/" + note["id"]), note)

    def test_invalid_writes_leave_no_changes(self):
        self.api.create("tupa.note", {"title": "No body"}, 400)
        self.api.create("tupa.unknown", {}, 400)
        self.api.create("tupa.file", {"title": "Missing", "assetId": "0" * 64}, 422)
        self.api.post("sync", {"operations": [edit(1, type="tupa.note", schemaVersion=2)]}, 400)
        self.assertEqual(self.api.get("sync")["items"], [])

    def test_golden_snapshot_restore_and_conflict(self):
        original = json.loads(Path(__file__).with_name("snapshot.json").read_text(encoding="utf8"))
        for _ in range(2):
            restored = self.api.post("restore", {"record": original})
            self.assertEqual(restored, {**original, "zoneId": self.zone})
        self.api.post("restore", {"record": {**original, "deleted": True}}, 409)
        self.assertEqual(self.api.get("records/" + original["id"]), restored)
        self.assertEqual(len(self.api.get("sync")["items"]), 1)

    def test_import_deduplication_and_search(self):
        payload = {"format": "markdown", "content": "# 日落\nSunset at 海边"}
        item = self.api.post("import", payload)["items"][0]
        self.assertEqual(self.api.post("import", payload)["items"], [item])
        for query in ("sun", "海边"):
            self.assertEqual(self.api.get("search?q=" + quote(query))["items"], [item])
        self.assertEqual(self.api.get("search?type=tupa.trip")["items"], [])

    def test_literal_search_across_scripts_and_revisions(self):
        item = self.note("Cafe", "A+B")

        def hits(text):
            return self.api.get("search?q=" + quote(text))["items"]

        self.assertEqual(hits("Ａ＋Ｂ"), [item])
        self.assertEqual(hits("旅行"), [])
        path = "records/" + item["id"]
        revised = self.api.call("PATCH", path, {"patch": {"content": "夜间旅行记 🏕️"}})
        self.assertEqual(hits("旅行"), [revised])
        self.assertEqual(hits("行记 🏕"), [revised])
        self.api.call("PATCH", path, {"patch": {"content": "Camping"}})
        self.assertEqual(hits("旅行"), [])

    def test_relation_is_zone_local_and_hidden_after_delete(self):
        a, b = self.note(), self.note()
        link = {"from": a["id"], "to": b["id"], "kind": "reference", "origin": "manual"}
        self.owner.create("tupa.relation", link, 422)
        self.api.create("tupa.relation", {**link, "origin": "ai"}, 400)
        relation = self.api.create("tupa.relation", link)
        path = "records/" + b["id"] + "/related"
        self.assertEqual(self.api.get(path)["items"], [{"record": a, "relation": relation}])
        self.api.delete("records/" + a["id"], 200)
        self.assertEqual(self.api.get(path)["items"], [])

    def test_restore_snapshot_removes_later_fields(self):
        note = self.note()
        path = "records/" + note["id"]
        seq = self.api.get(path + "/history")["items"][0]["seq"]
        self.api.call("PATCH", path, {"patch": {"title": "New", "later": 1}})
        self.api.delete(path, 200)
        restored = self.api.post(path + "/restore", {"seq": seq})
        self.assertFalse(restored["deleted"])
        self.assertEqual(restored["payload"], note["payload"])
        self.assertEqual(len(self.api.get(path + "/history")["items"]), 4)


class Sync(Case):
    def push(self, *operations, status=200):
        return self.api.post("sync", {"operations": operations}, status)

    def test_offline_replay_after_another_device_writes(self):
        initial = edit(1, type="tupa.note", patch={"title": "Initial", "content": "Before", "tag": "old"})
        self.push(initial)
        cursor = self.api.get("sync")["cursor"]
        local = edit(2, patch={"content": "After"}, unset=["tag"])
        receipt = self.push(local)
        # The response is lost. A second device edits a different field and deletes the note.
        remote = edit(3, patch={"title": "Renamed"}, deleted=True)
        remote["clock"] = remote["clock"][:-36] + uid(4)
        current = self.push(remote)["items"][0]
        self.assertEqual(self.push(local), receipt)
        self.assertNotEqual(receipt["items"][0], current)
        page = self.api.get("sync?cursor=" + str(cursor))
        self.assertEqual([row["record"] for row in page["items"]], [receipt["items"][0], current])
        self.assertTrue(current["deleted"])
        self.assertEqual(current["payload"], {"title": "Renamed", "content": "After"})
        for key in ("p:content", "p:tag"):
            self.assertEqual(current["clocks"][key], local["clock"])
        for key in ("p:title", "deleted"):
            self.assertEqual(current["clocks"][key], remote["clock"])
        self.assertEqual(self.api.get("records/" + initial["id"]), current)
        self.assertEqual(self.api.get("sync?cursor=" + str(page["cursor"]))["items"], [])

    def test_concurrent_field_order_and_tombstone(self):
        self.push(edit(1, type="tupa.note", patch={"title": "Draft", "content": "A", "tags": ["old"]}))
        self.push(edit(4, patch={"title": "Final"}), edit(2, patch={"title": "Old", "content": "B"}))
        self.push(edit(6, deleted=True, unset=["tags"]), edit(5, deleted=False, patch={"tags": ["stale"]}))
        current = self.api.get("records/" + uid(1))
        self.assertEqual(current["payload"], {"title": "Final", "content": "B"})
        self.assertTrue(current["deleted"])
        self.assertEqual(current["updatedAt"], edit(6)["clock"])
        self.assertEqual(self.api.get("records")["items"], [])
        self.assertFalse(self.push(edit(7, deleted=False))["items"][0]["deleted"])

    def test_batch_rejection_reports_only_the_position_and_error(self):
        first = edit(1, type="tupa.note", patch={"title": "Draft", "content": "Keep"})
        invalid = edit(2, id=uid(3), type="tupa.note", patch={"title": "Private title"})
        last = edit(3, patch={"content": "Last"})
        malformed = {**invalid, "op": "not-an-id"}
        self.assertEqual(self.push(first, malformed, last, status=400),
                         {"error": "invalid_request", "failedIndex": 1})
        self.assertEqual(self.api.get("sync")["items"], [])
        self.assertEqual(self.push(first, invalid, last, status=400),
                         {"error": "invalid_request", "failedIndex": 1})
        self.assertEqual(self.api.get("records/" + first["id"])["payload"]["content"], "Keep")
        conflict = {**last, "type": "tupa.trip"}
        self.assertEqual(self.push(first, conflict, status=422),
                         {"error": "invalid_type", "failedIndex": 1})
        self.push(first, last)
        self.assertEqual(len(self.api.get("sync")["items"]), 2)

    def test_partial_batch_replay_and_cursor(self):
        initial = edit(1, type="tupa.note", patch={"title": "Draft", "content": "A"})
        next_edit = edit(2, patch={"title": "Final"})
        self.push(initial, {**next_edit, "type": "tupa.trip"}, status=422)
        first = self.api.get("sync?cursor=0&limit=1")
        self.assertEqual(len(first["items"]), 1)
        receipts = self.push(initial, next_edit)
        self.assertEqual(self.push(initial, next_edit), receipts)
        self.push({**initial, "id": uid(3)}, status=409)
        page = self.api.get("sync?limit=1")
        self.assertTrue(page["hasMore"])
        self.assertEqual(page["items"][0]["record"], receipts["items"][0])
        tail = self.api.get("sync?cursor=" + str(page["cursor"]))
        self.assertFalse(tail["hasMore"])
        self.assertEqual([row["record"] for row in tail["items"]], [receipts["items"][1]])
        self.assertGreater(tail["cursor"], page["cursor"])
        self.assertEqual(self.api.get("sync?cursor=" + str(tail["cursor"]))["items"], [])


class Assets(Case):
    data = bytes(range(256)) + b"sample"
    digest = hashlib.sha256(data).hexdigest()
    path = "assets/" + digest

    def test_hash_visibility_and_retained_history(self):
        self.api.call("PUT", self.path, b"wrong", 422)
        self.api.get(self.path, 404)
        self.api.call("PUT", self.path, self.data, 201)
        self.api.call("PUT", self.path, self.data)
        self.assertEqual(self.api.get(self.path), self.data)
        self.owner.get(self.path, 404)
        self.other.get(self.path, 404)
        item = self.api.create("tupa.file", {"title": "Fixture", "assetId": self.digest})
        self.api.delete("records/" + item["id"], 200)
        self.api.delete(self.path, 409)
        self.assertEqual(self.api.get("storage")["bytes"], len(self.data))

    def test_resume_and_invalidate_link(self):
        spec = {"hash": self.digest, "size": len(self.data)}
        upload = self.api.post("assets/uploads", spec, 201)
        path = "assets/uploads/" + upload["id"]
        self.api.post(path + "/complete", {}, 409)
        self.api.call("PUT", path + "/parts/1", self.data)
        resumed = self.api.post("assets/uploads", spec, 201)
        self.assertEqual(resumed["id"], upload["id"])
        self.api.post(path + "/complete", {})
        link = self.api.post(self.path + "/downloads", {}, 201)["url"]
        self.assertTrue(link.startswith("/download/"))
        self.assertEqual(self.public.get(link), self.data)
        self.api.delete(self.path)
        self.public.get(link, 404)
        # A new copy of the same bytes must not revive the old link.
        self.api.call("PUT", self.path, self.data, 201)
        self.public.get(link, 404)
        fresh = self.api.post(self.path + "/downloads", {}, 201)["url"]
        self.assertEqual(self.public.get(fresh), self.data)


class Portability(Case):
    def test_operation_and_record_ids_are_local_to_a_zone(self):
        op = edit(1, type="tupa.note", patch={"title": "Here", "content": "A"})
        self.api.post("sync", {"operations": [op]})
        elsewhere = self.owner.post("zones", {"name": "Second namespace"}, 201)["id"]
        second = self.owner.in_zone(elsewhere)
        second.post("sync", {"operations": [{**op, "patch": {"title": "There", "content": "B"}}]})
        for client, title in [(self.api, "Here"), (second, "There")]:
            page = client.get("sync")
            self.assertEqual(len(page["items"]), 1)
            self.assertEqual(page["items"][0]["record"]["payload"]["title"], title)
            self.assertEqual(page["zoneId"], client.zone)

    def test_simultaneous_duplicate_submission_produces_one_change(self):
        from concurrent.futures import ThreadPoolExecutor
        op = edit(1, type="tupa.note", patch={"title": "Retry", "content": "Offline"})
        with ThreadPoolExecutor(max_workers=2) as pool:
            attempts = [pool.submit(self.api.post, "sync", {"operations": [op]}) for _ in range(2)]
            self.assertEqual(attempts[0].result(), attempts[1].result())
        self.assertEqual(len(self.api.get("sync")["items"]), 1)

    def test_rejected_operation_does_not_replace_a_receipt(self):
        op = edit(1, type="tupa.note", patch={"title": "Note", "content": "One"})
        receipt = self.api.post("sync", {"operations": [op]})
        other = {**op, "id": uid(99)}
        self.api.post("sync", {"operations": [other]}, 409)
        self.assertEqual(self.api.post("sync", {"operations": [op]}), receipt)
        self.api.get("records/" + uid(99), 404)

    def test_old_tombstone_and_unknown_fields_survive_restore(self):
        snapshot = json.loads(Path(__file__).with_name("snapshot.json").read_text(encoding="utf8"))
        snapshot["deleted"] = True
        snapshot["clocks"]["deleted"] = snapshot["updatedAt"]
        self.api.post("restore", {"record": snapshot})
        self.assertEqual(self.api.get("records")["items"], [])
        self.assertEqual(self.api.get("records?deleted=1")["items"], [{**snapshot, "zoneId": self.zone}])
        self.assertEqual(self.api.get("sync")["items"][0]["record"]["clocks"], snapshot["clocks"])

    def test_source_identity_and_type_are_immutable(self):
        payload = {"title": "Entry", "content": "Before"}
        created = self.api.create("tupa.note", payload, source="external-42")
        self.api.create("tupa.note", payload, 409, source="external-42")
        route = "records/" + created["id"]
        self.api.call("PATCH", route, {"source": "other", "patch": {"title": "Changed"}}, 409)
        self.api.call("PATCH", route, {"type": "tupa.trip", "patch": {"title": "Changed"}}, 422)
        self.assertEqual(self.api.get(route), created)

    def test_tied_times_have_stable_search_and_timeline_pages(self):
        when = "2026-12-21T01:00:00Z"
        events = [self.api.create("tupa.event", {"title": "TiedCadenza", "start": when})
                  for _ in range(4)]
        self.api.create("tupa.task", {"title": "TiedCadenza"})
        self.other.create("tupa.event", {"title": "TiedCadenza", "start": when})
        expected = sorted(events, key=lambda item: item["id"], reverse=True)
        for route in ("search?q=tiedcad&", "timeline?"):
            path = route + "type=tupa.event&limit=2"
            page = self.api.get(path)
            self.assertEqual(page["items"], expected[:2])
            last = self.api.get(path + "&offset=" + str(page["next"]))
            self.assertEqual(last["items"], expected[2:])
            self.assertIsNone(last["next"])

    def test_time_interval_filters_and_order(self):
        for index in (1, 0, 2):
            self.api.create("tupa.event", {
                "title": f"Appointment {index}", "start": f"2026-12-21T0{index}:00:00Z",
            })
        query = "timeline?from=2026-12-21T00:00:00Z&to=2026-12-21T02:00:00Z&limit=1"
        page = self.api.get(query)
        self.assertEqual([i["payload"]["title"] for i in page["items"]], ["Appointment 1"])
        last = self.api.get(query + "&offset=" + str(page["next"]))
        self.assertEqual([i["payload"]["title"] for i in last["items"]], ["Appointment 0"])
        self.assertIsNone(last["next"])
