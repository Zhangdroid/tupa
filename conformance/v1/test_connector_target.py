"""Review exactly one connector destination before a conditional update."""

from urllib.parse import urlencode

from wire import Case


SOURCE = "connector:v1:" + "e" * 64
PATH = "records/connector-target?" + urlencode({"type": "tupa.note", "source": SOURCE})
FIRST = "01905000-0030-7000-8000-000000000001"
SECOND = "01905000-0030-7000-8000-000000000002"


class ConnectorTarget(Case):
    def test_target_permissions_and_scope(self):
        note = self.api.create("tupa.note", {"title": "Private", "content": "Local"},
                               source=SOURCE, op=FIRST)
        self.assertEqual(self.api.get(PATH), {"op": FIRST, "record": note})
        self.owner.get(PATH, 404)
        self.other.in_zone(self.zone).get(PATH, 404)
        self.public.get(PATH, 401)
        issued = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": "read"}, 201)
        self.public.as_token(issued["token"]).get(PATH, 403)
        self.api.get(PATH + "&source=other", 400)
        self.api.get(PATH + "&extra=1", 400)
        self.api.get("records/connector-target?type=tupa.note&source=other", 400)

    def test_target_includes_the_live_operation_and_tombstone(self):
        note = self.api.create("tupa.note", {"title": "Title", "content": "A"},
                               source=SOURCE, op=FIRST)
        path = "records/" + note["id"]
        change = {"op": SECOND, "clock": "1718712000000-000001-" + FIRST, "patch": {"memo": "new"}}
        newer = self.api.call("PATCH", path, change)
        self.assertEqual(newer["updatedAt"], note["updatedAt"])
        self.assertEqual(self.api.get(PATH), {"op": SECOND, "record": newer})
        self.api.call("PATCH", path, {"expected": note["updatedAt"], "expectedOp": FIRST,
                                      "patch": {"content": "overwrite"}}, 409)
        deleted = self.api.delete(path, 200)
        review = self.api.get(PATH)
        self.assertNotEqual(review["op"], SECOND)
        self.assertEqual(review["record"], deleted)
        self.assertTrue(review["record"]["deleted"])
