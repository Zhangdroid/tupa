"""Single-zone graph expansion, live paths, and independent authorization checks."""

import json

from wire import Case


def endpoint(root):
    return "entities/" + root["id"] + "/graph"


class KnowledgeGraph(Case):
    def link(self, source, target, kind="mentions", origin="manual", **extra):
        return self.api.create("tupa.relation", {
            "from": source["id"], "to": target["id"], "origin": origin,
            "kind": "tupa.entity.v1." + kind, "evidence": "Directory", **extra,
        })

    def test_cycle_parallel_paths_and_inference(self):
        root = self.api.create("tupa.person", {"name": "Lin"})
        team = self.api.create("tupa.organization", {"name": "Studio"})
        note = self.note("Minutes", "hidden-marker")
        place = self.api.create("tupa.place", {"name": "Park"})
        one = self.link(note, root)
        two = self.link(root, team, "member")
        three = self.link(note, team, origin="import")
        four = self.link(note, team)
        ai = self.link(note, place, origin="ai", confidence=0.67)
        path = endpoint(root)
        page = self.api.get(path)
        self.assertFalse(page["truncated"])
        self.assertNotIn("hidden-marker", json.dumps(page))
        self.assertNotIn(place["id"], json.dumps(page))
        edges = page["items"]
        self.assertEqual([item["depth"] for item in edges], [1, 1, 2, 2])
        self.assertEqual([item["relationId"] for item in edges],
                         sorted([one["id"], two["id"]]) + sorted([three["id"], four["id"]]))
        self.assertTrue(all(item["evidence"] == "Directory" for item in edges))
        self.assertEqual(self.api.get(path + "?depth=1")["items"], edges[:2])
        limited = self.api.get(path + "?limit=2")
        self.assertEqual(limited["items"], edges[:2])
        self.assertTrue(limited["truncated"])
        inferred = self.api.get(path + "?includeInferred=yes")
        [suggestion] = [row for row in inferred["items"] if row["relationId"] == ai["id"]]
        self.assertEqual(suggestion["parentId"], note["id"])
        self.assertEqual(suggestion["assessment"], "inferred")
        self.assertEqual(suggestion["confidence"], 0.67)
        self.api.delete("records/" + note["id"], 200)
        [remaining] = self.api.get(path + "?includeInferred=yes")["items"]
        self.assertEqual(remaining["relationId"], two["id"])

    def test_intermediate_revisions_and_retractions(self):
        first, other = [self.api.create("tupa.person", {"name": "Lin"}) for _ in range(2)]
        self.link(self.note("Related"), other)
        duplicate = "entities/" + first["id"] + "/duplicates"
        path = endpoint(first)
        for change in ("revoke", "edit"):
            [hint] = self.api.get(duplicate)["items"]
            self.api.post(duplicate, {"confirm": True, "otherId": other["id"],
                                      "revision": hint["revision"], "otherRevision": hint["otherRevision"]})
            link, related = self.api.get(path)["items"]
            self.assertEqual(link["assessment"], "confirmed")
            self.assertEqual(link["review"]["entityRevision"], hint["revision"])
            self.assertEqual(related["parentId"], other["id"])
            if change == "revoke":
                self.api.delete(duplicate + "/" + other["id"], 200)
            else:
                self.api.call("PATCH", "records/" + other["id"], {"patch": {"name": "Changed"}})
            self.assertEqual(self.api.get(path)["items"], [])

    def test_scope_and_bounds(self):
        root = self.api.create("tupa.person", {"name": "Solo"})
        path = endpoint(root)
        self.other.in_zone(self.zone).get(path, 404)
        self.owner.get(path, 404)
        self.public.get(path, 401)
        scoped = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": "read"}, 201)
        self.public.as_token(scoped["token"]).get(path, 403)
        self.api.get(endpoint(self.note()), 422)
        for query in ("depth=0", "depth=5", "depth=2&depth=1", "limit=101",
                      "includeInferred=maybe", "zoneId=" + self.personal):
            self.api.get(path + "?" + query, 400)
