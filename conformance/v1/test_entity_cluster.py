"""A live identity component distinguishes direct confirmations from other paths."""

import json
from wire import Case


class EntityCluster(Case):
    def person(self):
        return self.api.create("tupa.person", {"name": "Lin", "private": "private-marker"})["id"]

    def confirm(self, left, right):
        path = "entities/" + left + "/duplicates"
        item = next(row for row in self.api.get(path)["items"] if row["otherId"] == right)
        return self.api.post(path, {"confirm": True, "otherId": right, "revision": item["revision"],
                                    "otherRevision": item["otherRevision"]})["id"]

    def cluster(self, root, query=""):
        return self.api.get("entities/" + root + "/cluster" + query)

    def test_path_provenance_and_withdrawal(self):
        a, b, c, outside = [self.person() for _ in range(4)]
        ab, bc = self.confirm(a, b), self.confirm(b, c)
        page = self.cluster(a)
        self.assertTrue(page["complete"])
        self.assertEqual(page["representativeId"], min(a, b, c))
        self.assertEqual(self.cluster(c)["representativeId"], min(a, b, c))
        self.assertNotIn(outside, json.dumps(page))
        self.assertNotIn("private-marker", json.dumps(page))
        first, second = page["items"]
        self.assertEqual((first["id"], first["assessment"], first["distance"]), (b, "direct", 1))
        self.assertEqual((second["id"], second["assessment"], second["distance"]), (c, "transitive", 2))
        for item, parent, edge in ((first, a, ab), (second, b, bc)):
            self.assertEqual(item["via"]["parentId"], parent)
            self.assertEqual(item["via"]["relationId"], edge)
            self.assertEqual(item["via"]["basis"], "name")
        for query in ("?depth=1", "?limit=1"):
            limited = self.cluster(a, query)
            self.assertFalse(limited["complete"])
            self.assertNotIn("representativeId", limited)
            self.assertEqual(limited["items"], [first])
        self.api.delete("entities/" + c + "/duplicates/" + b, 200)
        self.assertEqual(self.cluster(a)["items"], [first])
        self.assertEqual(self.cluster(c)["items"], [])
        self.assertEqual(self.api.get("records/" + c)["payload"]["name"], "Lin")
        self.confirm(b, c)
        self.assertEqual(len(self.cluster(a)["items"]), 2)
        self.api.call("PATCH", "records/" + b, {"patch": {"private": "Changed"}})
        self.assertEqual(self.cluster(a)["items"], [])

    def test_cycle_guard_and_permissions(self):
        a, b, c = [self.person() for _ in range(3)]
        for left, right in ((a, b), (b, c), (c, a)):
            self.confirm(left, right)
        result = self.cluster(a, "?depth=1&limit=2")
        self.assertTrue(result["complete"])
        self.assertEqual([item["id"] for item in result["items"]], sorted([b, c]))
        self.assertTrue(all(item["assessment"] == "direct" for item in result["items"]))
        path = "entities/" + a + "/cluster"
        for bad in ("depth=7", "limit=0", "scope=all", "depth=1&depth=2"):
            self.api.get(path + "?" + bad, 400)
        self.other.in_zone(self.zone).get(path, 404)
        self.owner.get(path, 404)
        self.public.get(path, 401)
        token = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": "read"}, 201)
        self.public.as_token(token["token"]).get(path, 403)
        self.api.delete("records/" + c, 200)
        self.assertEqual([i["id"] for i in self.cluster(a)["items"]], [b])
        self.api.get("entities/" + c + "/cluster", 404)
