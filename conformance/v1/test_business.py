"""Direct business links and explicitly approved private source pointers."""

from wire import Case

PATH = "me/entity-references"


class Business(Case):
    def test_direct_links_have_typed_local_endpoints(self):
        note = self.note()
        book = self.api.create("tupa.book", {"title": "Field guide"})
        person = self.api.create("tupa.person", {"name": "Author"})
        task = self.api.create("tupa.task", {"title": "Review"})
        trip = self.api.create("tupa.trip", {"title": "Hike"})
        for kind, start, end in (("cites", note, book), ("author", book, person),
                                 ("followUp", task, note), ("itinerary", trip, task)):
            link = {"kind": "tupa.entity.v1." + kind, "origin": "manual",
                    "from": start["id"], "to": end["id"]}
            edge = self.api.create("tupa.relation", link)
            related = self.api.get("records/" + start["id"] + "/related")
            self.assertIn({"relation": edge, "record": end}, related["items"])
            self.api.create("tupa.relation", {**link, "grantId": self.zone}, 400)
            self.api.create("tupa.relation", {**link, "to": (book if kind == "author" else person)["id"]}, 422)
        outside = self.owner.create("tupa.book", {"title": "Private"})
        self.api.create("tupa.relation", {"kind": "tupa.entity.v1.cites",
                        "from": note["id"], "to": outside["id"], "origin": "manual"}, 422)
        self.api.delete("records/" + book["id"], 200)
        direct = self.api.get("records/" + note["id"] + "/related")["items"]
        self.assertEqual([row["record"]["id"] for row in direct], [task["id"]])

    def test_private_grant_and_versions(self):
        source_zone = self.owner.post("zones", {"name": "Library"}, 201)["id"]
        library = self.owner.in_zone(source_zone)
        book = library.create("tupa.book", {"title": "Private", "other": "Restricted"})
        policy = {"zoneId": source_zone, "policy": {
            "kind": "book.title", "recordTypes": ["tupa.book"]}}
        item = self.owner.post("me/app-grants/preview", policy)["items"][0]
        grant = self.owner.post("me/app-grants", {"appId": "example.notes", **policy}, 201)
        note = self.api.create("tupa.note", {"title": "Reading", "content": ""}, op=self.zone)
        body = {"zoneId": self.zone, "entityId": note["id"], "targetType": note["type"],
                "appId": "example.notes", "grantId": grant["id"], "ref": item["ref"],
                "confirm": True, "expectedTargetOp": self.zone}
        legacy = PATH + "?zoneId=" + self.zone + "&entityId=" + note["id"]
        query = legacy + "&appId=example.notes&targetType=tupa.note"
        for key in ("confirm", "expectedTargetOp", "appId", "targetType"):
            self.owner.post(PATH, {k: v for k, v in body.items() if k != key}, 400)
        self.owner.post(PATH, {**body, "expectedTargetOp": source_zone}, 409)
        self.owner.post(PATH, {**body, "targetType": "tupa.book"}, 409)
        self.owner.post(PATH, {**body, "appId": "example.books"}, 404)
        self.owner.post(PATH, {**body, "confirm": False}, 400)
        self.other.post(PATH, body, 404)
        app = self.public.as_token(grant["token"])
        app.post(PATH, body, 403)
        first = self.owner.post(PATH, body)
        self.assertEqual(self.owner.post(PATH, body), first)
        self.assertEqual(self.owner.get(query)["items"], [
            {**first, "grantId": grant["id"], "ref": item["ref"], "value": "Private"}])
        app.get(query, 403)
        self.assertEqual(self.other.get(query)["items"], [])
        self.assertEqual(self.owner.get(legacy)["items"], [])
        self.assertEqual(self.owner.get(query.replace("notes", "books"))["items"], [])
        self.owner.get(query + "&appId=example.notes", 400)
        self.assertEqual([row["record"] for row in self.api.get("sync")["items"]], [note])
        library.call("PATCH", "records/" + book["id"], {"patch": {"title": "Changed"}})
        self.assertEqual(self.owner.get(query)["items"], [])
        self.owner.post(PATH, body, 409)
        fresh = self.owner.post("me/app-grants/preview", policy)["items"][0]
        body["ref"] = fresh["ref"]
        self.owner.post(PATH, body)
        self.owner.delete("me/app-grants/" + grant["id"])
        self.assertEqual(self.owner.get(query)["items"], [])
        self.owner.post(PATH, body, 404)
