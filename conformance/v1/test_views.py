"""Personal views for explicit visits and other selected shared facts."""

import json

from wire import Case


class PersonalViews(Case):
    def setUp(self):
        super().setUp()
        self.viewer = self.api.create("tupa.participant", {"name": "Private Viewer"})["id"]
        self.other_person = self.api.create("tupa.participant", {"name": "Other Person"})["id"]
        self.binding = self.owner.post("me/bindings", {"zoneId": self.zone,
                                                       "participantId": self.viewer}, 201)["id"]

    def authorize(self, purpose):
        self.owner.post("me/projection-policy", {"zoneId": self.zone, "purpose": purpose,
                                                 "enabled": True}, 204)
        grant = self.owner.post("me/projection-grants", {"bindingId": self.binding,
                                                        "appId": "example.app", "purpose": purpose}, 201)
        return self.public.as_token(grant["token"])

    def only(self, app, purpose, expected):
        page = app.get("projections")
        self.assertEqual(page["purpose"], purpose)
        self.assertEqual(len(page["items"]), 1)
        item = page["items"][0]
        self.assertEqual(item, {**expected, "key": item["key"], "revision": item["revision"]})
        for secret in [self.zone, self.viewer, self.other_person, "Private", "hidden"]:
            self.assertNotIn(secret, json.dumps(page))
        return item

    def test_explicit_visits_exclude_precise_location_and_companions(self):
        purpose = "places.visits.v1"
        app = self.authorize(purpose)
        place = self.api.create("tupa.place", {"name": "Old Town", "address": "Private street",
                                               "location": {"lat": 37.77, "lng": -122.41}})
        value = {"participantId": self.viewer, "placeId": place["id"], "day": "2026-12-21"}
        visit = self.api.create("tupa.visit", {"visit": value})
        self.api.create("tupa.visit", {"visit": {**value, "selected": True,
                                                  "participantId": self.other_person}})
        self.assertEqual(app.get("projections")["items"], [])
        outside = self.owner.create("tupa.place", {"name": "Elsewhere"})
        for wrong in [outside["id"], self.viewer]:
            self.api.create("tupa.visit", {"visit": {**value, "placeId": wrong}}, 422)
        route = "records/" + visit["id"]
        patch = {"patch": {"visit": {**value, "selected": True}}, "expected": visit["updatedAt"]}
        current = self.api.call("PATCH", route, patch)
        original = self.only(app, purpose, {"day": value["day"], "place": "Old Town"})
        source = "records/" + place["id"]
        self.api.call("PATCH", source, {"patch": {"address": "hidden"}})
        self.assertEqual(app.get("projections")["items"], [original])
        self.api.call("PATCH", source, {"patch": {"name": "Harbour"}})
        changed = self.only(app, purpose, {"day": value["day"], "place": "Harbour"})
        self.assertEqual(original["key"], changed["key"])
        self.assertNotEqual(original["revision"], changed["revision"])
        self.api.call("PATCH", route, {"patch": {"visit": value}, "expected": current["updatedAt"]})
        self.api.call("PATCH", route, patch, 409)
        self.assertEqual(app.get("projections")["items"], [])
        self.api.create("tupa.visit", {"visit": {**value, "selected": True}})
        self.api.delete(source, 200)
        self.assertEqual(app.get("projections")["items"], [])
        app.get("records", 401)
        app.rpc(status=401)

    def test_only_selected_passages_reach_notes_and_never_a_visit_grant(self):
        purpose = "books.highlights.v1"
        notes = self.authorize(purpose)
        places = self.authorize("places.visits.v1")
        book = self.api.create("tupa.book", {"title": "Voyage", "sourceMemo": "Private purchase"})
        passage = {"participantId": self.viewer, "bookId": book["id"],
                   "page": 18, "excerpt": "A small boat."}
        item = self.api.create("tupa.highlight", {"highlight": passage})
        self.api.create("tupa.highlight", {"highlight": {**passage, "participantId": self.other_person,
                                                          "selected": True, "excerpt": "hidden"}})
        self.api.create("tupa.note", {"title": "Private", "content": "hidden"})
        self.assertEqual(notes.get("projections")["items"], [])
        route = "records/" + item["id"]
        shared = self.api.call("PATCH", route, {"expected": item["updatedAt"],
                               "patch": {"highlight": {**passage, "selected": True}}})
        self.only(notes, purpose, {"book": "Voyage", "page": 18, "excerpt": "A small boat."})
        self.assertEqual(places.get("projections")["items"], [])
        self.api.create("tupa.highlight", {"highlight": {**passage, "page": 0}}, 400)
        self.api.create("tupa.highlight", {"highlight": {**passage, "excerpt": "x" * 1201}}, 400)
        self.api.create("tupa.highlight", {"highlight": {**passage, "bookId": self.viewer}}, 422)
        self.api.call("PATCH", route, {"expected": shared["updatedAt"], "deleted": True})
        self.assertEqual(notes.get("projections")["items"], [])

    def test_replayed_selection_cannot_acknowledge_a_different_consent_choice(self):
        app = self.authorize("places.visits.v1")
        place = self.api.create("tupa.place", {"name": "Old Town"})
        visit = {"participantId": self.viewer, "placeId": place["id"],
                 "day": "2026-12-21", "selected": True}
        op = {"id": "01900000-0000-7000-8000-000000000001",
              "op": "01900000-0000-7000-8000-000000000002", "type": "tupa.visit",
              "patch": {"visit": visit}}

        def send(change, status=200):
            return self.api.post("sync", {"operations": [change]}, status)

        receipt = send(op)
        withdrawn = {**op, "patch": {"visit": {**visit, "selected": False}}}
        send(withdrawn, 409)
        self.only(app, "places.visits.v1", {"place": "Old Town", "day": visit["day"]})
        correction = {**withdrawn, "op": "01900000-0000-7000-8000-000000000003",
                      "expected": receipt["items"][0]["updatedAt"], "unset": ["optional"]}
        corrected = send(correction)
        self.assertEqual(send(correction), corrected)
        send({**correction, "unset": []}, 409)
        self.assertEqual(send({**op, "patch": {"visit": dict(reversed(list(visit.items())))}}), receipt)
        self.assertEqual(app.get("projections")["items"], [])
