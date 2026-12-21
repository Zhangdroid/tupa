"""One-hop, zone-bound entity views over HTTP without SDK or implementation imports."""

import json
from urllib.parse import urlencode

from wire import Case


def graph(record, view, **filters):
    path = "entities/" + record["id"] + "/" + view
    return path + ("?" + urlencode(filters) if filters else "")


class EntityGraph(Case):
    def person(self, name="Lin"):
        return self.api.create("tupa.person", {"name": name, "private": "private-marker"})

    def confirm(self, subject, other):
        path = graph(subject, "duplicates")
        hint = next(h for h in self.api.get(path)["items"] if h["otherId"] == other["id"])
        return self.api.post(path, {"confirm": True, "otherId": other["id"],
                                    "revision": hint["revision"], "otherRevision": hint["otherRevision"]})

    def link(self, source, target, kind, origin="manual", **extra):
        return self.api.create("tupa.relation", {
            "from": source["id"], "to": target["id"], "origin": origin,
            "kind": "tupa.entity.v1." + kind, "private": "private-marker", **extra,
        })

    def test_direct_confirmation_points_to_reviewed_history(self):
        first, middle, last = self.person(), self.person(), self.person()
        decision = self.confirm(first, middle)
        self.confirm(middle, last)
        page = self.api.get(graph(first, "identity"))
        self.assertEqual(page["entity"]["id"], first["id"])
        self.assertEqual(page["entity"]["zoneId"], self.zone)
        self.assertNotIn("private-marker", json.dumps(page))
        self.assertEqual(len(page["items"]), 1)
        [item] = page["items"]
        self.assertEqual(item["record"]["id"], middle["id"])
        self.assertEqual(item["relationId"], decision["id"])
        self.assertEqual(item["assessment"], "confirmed")
        self.assertEqual(item["evidence"], "name")
        self.assertEqual(item["status"], "current")
        for key, record in [("entity", first), ("other", middle)]:
            history = self.api.get("records/" + record["id"] + "/history")["items"]
            self.assertEqual(item["review"][key + "Seq"], history[0]["seq"])
            self.assertEqual(item["review"][key + "Clock"], record["updatedAt"])
            self.assertEqual(item["review"][key + "Revision"],
                             (page["entity"] if key == "entity" else item["record"])["revision"])
        reverse = self.api.get(graph(middle, "identity", limit=1))
        self.assertIn("next", reverse)
        rest = self.api.get(graph(middle, "identity", after=reverse["next"]))
        both = reverse["items"] + rest["items"]
        self.assertEqual({row["record"]["id"] for row in both}, {first["id"], last["id"]})
        self.api.call("PATCH", "records/" + middle["id"], {"patch": {"name": "New name"}})
        [stale] = self.api.get(graph(first, "identity"))["items"]
        self.assertEqual(stale["status"], "stale")
        self.assertEqual(stale["review"], item["review"])
        self.assertNotEqual(stale["record"]["revision"], stale["review"]["otherRevision"])
        self.api.delete(graph(first, "duplicates") + "/" + middle["id"], 200)
        [withdrawn] = self.api.get(graph(first, "identity"))["items"]
        self.assertEqual(withdrawn["status"], "revoked")
        self.assertNotIn("New name", json.dumps(withdrawn))
        self.assertEqual(self.api.get(graph(first, "relations"))["items"], [])

    def test_inferred_contacts_are_separate_and_redacted_after_deletion(self):
        person = self.person()
        contact = self.api.create("tupa.contact", {"name": "Lia", "email": "hidden@example.test"})
        edge = self.link(contact, person, "identity", "ai", evidence="Similar signature", confidence=0.75)
        self.link(self.note(), person, "mentions")
        [item] = self.api.get(graph(person, "identity"))["items"]
        self.assertEqual(item["relationId"], edge["id"])
        self.assertEqual(item["assessment"], "inferred")
        self.assertEqual(item["status"], "unverified")
        self.assertEqual(item["origin"], "ai")
        self.assertEqual(item["confidence"], 0.75)
        self.assertEqual(item["evidence"], "Similar signature")
        self.assertNotIn("review", item)
        self.assertNotIn("hidden@example.test", json.dumps(item))
        self.api.delete("records/" + contact["id"], 200)
        [gone] = self.api.get(graph(person, "identity"))["items"]
        self.assertEqual(gone["status"], "deleted")
        self.assertEqual(set(gone["record"]), {"id", "type", "revision"})
        self.assertNotIn("confidence", gone)
        self.assertNotIn("evidence", gone)
        for view in ("relations", "timeline"):
            self.assertEqual(self.api.get(graph(person, view, origin="ai"))["items"], [])

    def test_meeting_timeline_has_exclusive_end_and_stable_ties(self):
        person = self.person()
        team = self.api.create("tupa.organization", {"name": "Cycling club"})
        membership = self.link(person, team, "member", "import")
        rows = []
        for title, date in [("Before", "2025-12-31T23:59:59Z"), ("Start", "2026-01-01T08:00:00+08:00"),
                            ("Meeting", "2026-01-03T10:00:00Z"), ("Visit", "2026-01-03T10:00:00Z"),
                            ("After", "2026-02-01T00:00:00Z")]:
            event = self.api.create("tupa.event", {"title": title, "start": date, "other": "private-marker"})
            rows.append(self.link(event, person, "attendee"))
        filters = {"from": "2026-01-01T00:00:00Z", "to": "2026-02-01T00:00:00Z",
                   "direction": "in", "kind": "tupa.entity.v1.attendee", "origin": "manual", "limit": 1}
        seen = []
        for _ in range(3):
            page = self.api.get(graph(person, "timeline", **filters))
            [item] = page["items"]
            self.assertNotIn("private-marker", json.dumps(page))
            self.assertEqual(item["assessment"], "asserted")
            seen.append(item["relationId"])
            if "next" not in page:
                break
            filters["after"] = page["next"]
        self.assertNotIn("next", page)
        self.assertEqual(seen, sorted([rows[2]["id"], rows[3]["id"]]) + [rows[1]["id"]])
        [outgoing] = self.api.get(graph(person, "relations", direction="out", origin="import"))["items"]
        self.assertEqual(outgoing["relationId"], membership["id"])
        self.assertEqual(outgoing["assessment"], "imported")
        self.assertEqual(outgoing["record"]["label"], "Cycling club")
        self.assertEqual(self.api.get(graph(person, "identity"))["items"], [])

    def test_cursor_binding_filters_and_session_isolation(self):
        person, other = self.person(), self.person()
        for _ in range(3):
            self.link(self.note(), person, "mentions")
        first = self.api.get(graph(person, "relations", limit=1))
        after = first["next"]
        second = self.api.get(graph(person, "relations", after=after))
        rows = first["items"] + second["items"]
        ids = [row["relationId"] for row in rows]
        self.assertEqual(len(set(ids)), 3)
        self.assertEqual(ids, sorted(ids))
        self.api.get(graph(other, "relations", after=after), 409)
        self.api.get(graph(person, "relations", origin="ai", after=after), 409)
        self.api.get(graph(person, "timeline", after=after), 409)
        self.api.get(graph(person, "relations", after="bad"), 400)
        self.api.get(graph(person, "relations", direction="both"), 400)
        self.api.get(graph(person, "identity", limit=51), 400)
        self.api.get(graph(person, "identity", kind="custom"), 400)
        self.api.get(graph(person, "timeline", **{"from": "2026-01-01T00:00:00Z",
                                                  "to": "2026-01-01T00:00:00Z"}), 400)
        unsupported = self.note()
        self.api.get(graph(person, "relations", after=after), 409)
        scoped = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": "write"}, 201)
        writer = self.public.as_token(scoped["token"])
        for view in ("identity", "relations", "timeline"):
            path = graph(person, view)
            self.public.get(path, 401)
            self.owner.get(path, 404)
            self.other.in_zone(self.zone).get(path, 404)
            writer.get(path, 403)
            self.api.get(graph(unsupported, view), 422)
        self.api.delete("records/" + person["id"], 200)
        self.api.get(graph(person, "identity"), 404)
