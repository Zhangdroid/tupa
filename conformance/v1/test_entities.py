"""Portable Tupa v1 entity and directed relationship contract."""

from wire import Case


class Entities(Case):
    def test_profiles_are_additive_searchable_and_described(self):
        examples = {
            "person": ({"name": "Sam"}, {"givenName": "Sam", "familyName": "Liu"}),
            "organization": ({"name": "Club"}, {"legalName": "Club Inc."}),
            "place": ({"name": "Hall"}, {"address": "1 Main Street"}),
            "event": ({"title": "Talk", "start": "2026-01-01T12:00:00Z"}, {"description": "Annual"}),
        }
        for kind, (base, profile) in examples.items():
            name = "tupa." + kind
            schema = self.api.get("schemas/" + name)["payload"]
            self.assertIn("entityV1", schema["properties"])
            before = self.api.create(name, {**base, "extra": {"custom": True}})
            path = "records/" + before["id"]
            profile["aliases"] = ["Alias" + kind]
            self.api.call("PATCH", path, {"patch": {"entityV1": profile}})
            after = self.api.get(path)
            self.assertEqual(after["payload"], {**before["payload"], "entityV1": profile})
            self.assertEqual(self.api.get("search?q=Alias" + kind)["items"], [after])
            self.api.call("PATCH", path, {"patch": {"entityV1": {"aliases": [" "]}}}, 400)
            self.assertEqual(self.api.get(path), after)

    def test_directed_links_and_evidence(self):
        event = self.api.create("tupa.event", {"title": "Talk", "start": "2026-01-01T12:00:00Z"})
        person = self.api.create("tupa.person", {"name": "Sam"})
        org = self.api.create("tupa.organization", {"name": "Club"})
        place = self.api.create("tupa.place", {"name": "Hall"})
        contact = self.api.create("tupa.contact", {"name": "Sam"})
        for kind, source, target in [
            ("member", person, org), ("attendee", event, person), ("organizer", event, org),
            ("venue", event, place), ("mentions", self.note(), event), ("identity", contact, person),
        ]:
            link = {"kind": "tupa.entity.v1." + kind, "from": source["id"], "to": target["id"]}
            manual = {**link, "origin": "manual"}
            self.api.create("tupa.relation", {**manual, "from": target["id"], "to": source["id"]}, 422)
            edge = self.api.create("tupa.relation", manual)
            for a, b in [(source, target), (target, source)]:
                items = self.api.get("records/" + a["id"] + "/related")["items"]
                self.assertIn({"relation": edge, "record": b}, items)
        ai = {**link, "origin": "ai", "confidence": 0.8, "evidence": "Matching name"}
        for change in [{"evidence": " "}, {"confidence": 1.1}]:
            self.api.create("tupa.relation", {**ai, **change}, 400)
        edge = self.api.create("tupa.relation", ai)
        self.assertEqual(edge["payload"], ai)
        path = "records/" + edge["id"]
        self.api.call("PATCH", path, {"patch": {"to": org["id"]}}, 422)
        self.assertEqual(self.api.get(path), edge)

    def test_links_cannot_cross_zones_even_for_an_owner(self):
        org = self.api.create("tupa.organization", {"name": "Club"})
        person = self.owner.create("tupa.person", {"name": "Sam"})
        link = {"kind": "tupa.entity.v1.member", "origin": "manual",
                "from": person["id"], "to": org["id"]}
        self.api.create("tupa.relation", link, 422)
        self.owner.create("tupa.relation", link, 422)
        self.assertEqual(self.api.get("records/" + org["id"] + "/related")["items"], [])
