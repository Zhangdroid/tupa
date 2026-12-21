"""Batch previews are hints only and never mutate the records or graph."""

import itertools
import json

from wire import Case

PATH = "entities/duplicates/preview"


class BatchReview(Case):
    def test_preview_review_staleness_and_undo(self):
        a = self.api.create("tupa.person", {"name": "private-name", "entityV1": {"aliases": ["Jay"]}})
        b = self.api.create("tupa.person", {"name": "ＪＡＹ", "private": "do-not-share"})
        place = self.api.create("tupa.place", {"name": "Jay"})
        selected = {"ids": [b["id"], place["id"], a["id"]]}

        def preview():
            result = self.api.post(PATH, selected)
            self.assertEqual(result["scanned"], 1)
            self.assertNotIn("private", json.dumps(result))
            self.assertNotIn("do-not-share", json.dumps(result))
            self.assertEqual(len(result["items"]), 1)
            return result["items"][0]

        proposal = preview()
        self.assertEqual(proposal["status"], "candidate")
        self.assertEqual(proposal["basis"], "alias")
        self.assertEqual(self.api.get("records?type=tupa.relation")["items"], [])
        route = "entities/" + proposal["id"] + "/duplicates"
        self.api.post(route, proposal["confirmation"], 400)
        approved = {**proposal["confirmation"], "confirm": True}
        edge = self.api.post(route, approved)
        live = preview()
        self.assertEqual((live["status"], live["relationId"]), ("current", edge["id"]))
        self.assertNotIn("confirmation", live)
        self.assertEqual(self.api.get("records/" + a["id"]), a)
        self.assertEqual(self.api.get("records/" + b["id"]), b)
        self.api.call("PATCH", "records/" + b["id"], {"patch": {"name": "jay"}})
        stale = preview()
        self.assertEqual(stale["status"], "stale")
        self.assertNotIn("confirmation", stale)
        self.api.delete(route + "/" + proposal["otherId"], 200)
        self.api.post(route, approved, 409)
        revoked = preview()
        self.assertEqual(revoked["status"], "revoked")
        self.assertEqual(self.api.post(route, {**revoked["confirmation"], "confirm": True})["id"],
                         edge["id"])

    def test_scans_include_each_pair_once_across_boundaries(self):
        ids = sorted(self.api.create("tupa.place", {"name": "Lake"})["id"] for _ in range(34))
        expected = set(itertools.combinations(ids, 2))
        query = {"type": "tupa.place"}
        page = self.api.post(PATH, query)
        first = page["next"]
        observed = []
        seen = set()
        while True:
            observed.extend((entry["id"], entry["otherId"]) for entry in page["items"])
            if "next" not in page:
                break
            self.assertNotIn(page["next"], seen)
            seen.add(page["next"])
            page = self.api.post(PATH, {**query, "after": page["next"]})
        self.assertEqual(len(observed), len(expected))
        self.assertEqual(set(observed), expected)
        self.api.post(PATH, {"type": "tupa.person", "after": first}, 409)
        self.note()
        self.api.post(PATH, {**query, "after": first}, 409)

    def test_strict_bounds_and_owner_scope(self):
        a = self.api.create("tupa.person", {"name": "Sam"})["id"]
        outside = self.owner.create("tupa.person", {"name": "Sam"})["id"]
        self.api.post(PATH, {"ids": [a, outside]}, 404)
        self.api.post(PATH, {"ids": [a, self.note()["id"]]}, 422)
        for invalid in ({"ids": [a, a]}, {"ids": [a]}, {"type": "tupa.note"},
                        {"type": "tupa.person", "confirm": True}, {"ids": [a] * 33}):
            self.api.post(PATH, invalid, 400)
        writer = self.owner.post("me/tokens", {"scope": "write", "zoneId": self.zone}, 201)
        self.public.as_token(writer["token"]).post(PATH, {"type": "tupa.person"}, 403)
        self.other.in_zone(self.zone).post(PATH, {"type": "tupa.person"}, 404)
