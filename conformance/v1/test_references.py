"""An owner can connect evidence across zones without changing the shared record."""

from wire import Case

PATH = "me/entity-references"


class References(Case):
    def setUp(self):
        super().setUp()
        self.entity = self.api.create("tupa.place", {"name": "Kyoto"})
        self.source = self.owner.create("tupa.book", {"title": self.id(), "author": "Secret"})
        self.config = {"zoneId": self.personal, "policy": {
            "kind": "book.title", "recordTypes": ["tupa.book"]}}
        page = self.owner.post("me/app-grants/preview", self.config)
        self.item = next(i for i in page["items"] if i["ref"]["recordId"] == self.source["id"])
        self.grant = self.owner.post("me/app-grants", {
            "appId": "example.library", **self.config}, 201)
        self.input = {"zoneId": self.zone, "entityId": self.entity["id"],
                      "ref": self.item["ref"], "grantId": self.grant["id"]}
        self.query = PATH + "?zoneId=" + self.zone + "&entityId=" + self.entity["id"]

    def test_private_and_idempotent(self):
        result = self.owner.post(PATH, self.input)
        self.assertEqual(result, self.owner.post(PATH, self.input))
        self.other.post(PATH, self.input, 404)
        self.other.delete(PATH + "/" + result["id"])
        self.assertEqual(self.other.get(self.query), {"items": []})
        self.assertEqual(self.owner.get(self.query), {"items": [
            {**result, "grantId": self.grant["id"], **self.item}]})
        self.assertEqual(self.api.get("records/" + self.entity["id"]), self.entity)
        self.assertEqual(self.api.get("records/" + self.entity["id"] + "/related")["items"], [])
        app = self.public.as_token(self.grant["token"])
        app.get(self.query, 403)
        app.post(PATH, self.input, 403)
        self.owner.delete("me/app-grants/" + self.grant["id"])
        self.assertEqual(self.owner.get(self.query), {"items": []})
        self.owner.post(PATH, self.input, 404)

    def test_stale_and_forged(self):
        self.owner.post(PATH, {**self.input, "zoneId": self.personal}, 400)
        self.owner.post(PATH, {**self.input, "entityId": self.note()["id"]}, 409)
        self.owner.post(PATH, {**self.input, "ref": {
            **self.item["ref"], "digest": "0" * 64}}, 409)
        self.owner.post(PATH, self.input)
        self.owner.call("PATCH", "records/" + self.source["id"], {"patch": {"title": "Changed"}})
        self.assertEqual(self.owner.get(self.query), {"items": []})
        self.owner.post(PATH, self.input, 409)

    def test_fixed_selection_paging_and_removal(self):
        fixed = self.owner.post("me/app-grants", {
            "appId": "example.library", "zoneId": self.personal, "sources": [self.item["ref"]]}, 201)
        first = self.owner.post(PATH, self.input)
        second = self.owner.post(PATH, {**self.input, "grantId": fixed["id"]})
        page = self.owner.get(self.query + "&limit=1")
        tail = self.owner.get(self.query + "&limit=1&after=" + page["next"])
        self.assertNotIn("next", tail)
        self.assertEqual([i["id"] for i in page["items"] + tail["items"]],
                         sorted([first["id"], second["id"]]))
        self.owner.delete(PATH + "/" + first["id"])
        self.owner.delete(PATH + "/" + first["id"])
        self.assertEqual(self.owner.get(self.query)["items"][0]["id"], second["id"])
        self.api.delete("records/" + self.entity["id"], 200)
        self.assertEqual(self.owner.get(self.query), {"items": []})
