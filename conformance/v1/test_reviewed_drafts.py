"""A private source link requires both the reviewed operation and a live grant."""

from wire import Case


class ReviewedDrafts(Case):
    def test_pin_event_and_source_before_linking(self):
        owner = self.other
        book = owner.create("tupa.book", {"title": "Private book"})
        zone = owner.post("zones", {"name": "Review schedule"}, 201)["id"]
        target = owner.in_zone(zone)
        policy = {"zoneId": book["zoneId"], "policy": {
            "kind": "book.title", "recordTypes": ["tupa.book"]}}
        grant = owner.post("me/app-grants", {"appId": "example.schedule", **policy}, 201)
        page = owner.post("me/app-grants/preview", policy)
        ref = next(item["ref"] for item in page["items"] if item["ref"]["recordId"] == book["id"])
        body = {"type": "tupa.event", "id": self.zone, "op": self.personal,
                "payload": {"title": "Visit", "start": "2027-01-01T04:00:00Z",
                            "itineraryV1": {"kind": "stop", "timeZone": "UTC"}}}
        created = target.post("records", body, 201)
        self.assertEqual(target.post("records", body, 201), created)
        route = "me/entity-references"
        link = {"grantId": grant["id"], "ref": ref, "zoneId": zone,
                "entityId": created["id"], "expectedTargetOp": body["op"]}
        owner.post(route, {**link, "expectedTargetOp": "wrong"}, 400)
        owner.post(route, {**link, "expectedTargetOp": self.zone}, 409)
        first = owner.post(route, link)
        self.assertEqual(owner.post(route, link), first)
        self.assertEqual([row["record"] for row in target.get("sync")["items"]], [created])
        owner.delete(route + "/" + first["id"])
        target.call("PATCH", "records/" + created["id"], {"patch": {"title": "Updated"}})
        owner.post(route, link, 409)
        query = route + "?zoneId=" + zone + "&entityId=" + created["id"]
        self.assertEqual(owner.get(query)["items"], [])
        owner.delete("me/app-grants/" + grant["id"])
