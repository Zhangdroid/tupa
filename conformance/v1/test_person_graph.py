"""Owner-only automatic people views across explicitly selected zones."""
import json
from wire import Case

GRAPH = "me/people/graph"
ISOLATION = "me/people/isolation"


class PersonGraph(Case):
    def person(self, api, name="Lin", email="lin@example.test", origin="manual"):
        p = api.create("tupa.person", {"name": name})
        c = api.create("tupa.contact", {"name": name, "email": email})
        link = api.create("tupa.relation", {"from": c["id"], "to": p["id"],
                          "kind": "tupa.entity.v1.identity", "origin": origin})
        return {"personId": p["id"], "zoneId": p["zoneId"]}, c["id"], link["id"]

    def second(self):
        return self.owner.in_zone(self.owner.post("zones", {"name": self.id() + "-2"}, 201)["id"])

    def test_automatic_and_reversible(self):
        other = self.second()
        a, _, _ = self.person(self.api)
        b, contact, link = self.person(other, "ＬＩＮ")
        note = other.create("tupa.note", {"title": "Travel", "content": "hidden-body"})
        other.create("tupa.relation", {"from": note["id"], "to": b["personId"],
                     "kind": "tupa.entity.v1.mentions", "origin": "manual"})
        request = dict(a, zoneIds=[self.zone, b["zoneId"]])
        page = self.owner.post(GRAPH, request)
        first, second = page["members"]
        self.assertEqual([first["basis"], second["basis"]], ["root", "contact_and_name"])
        self.assertEqual(second["proof"]["relationId"], link)
        self.assertEqual(second["proof"]["contactId"], contact)
        self.assertEqual(second["graph"]["entity"]["id"], b["personId"])
        self.assertIn(note["id"], json.dumps(page))
        self.assertNotIn("hidden-body", json.dumps(page))
        self.assertNotIn("lin@example.test", json.dumps(page))
        original = self.api.get("entities/" + a["personId"] + "/graph")
        self.assertNotIn(b["personId"], json.dumps(original))
        self.owner.post(ISOLATION, dict(b, isolated=True), 204)
        self.assertEqual(len(self.owner.post(GRAPH, request)["members"]), 1)
        self.assertTrue(self.owner.post(GRAPH, dict(request, **b))["isolated"])
        self.owner.post(ISOLATION, dict(b, isolated=False), 204)
        self.assertEqual(self.owner.post(GRAPH, request), page)
        other.delete("records/" + contact, 200)
        self.assertEqual(len(self.owner.post(GRAPH, request)["members"]), 1)
        self.assertEqual(self.api.get("entities/" + a["personId"] + "/graph"), original)

    def test_name_alone_imports_and_collisions_do_not_merge(self):
        a, _, _ = self.person(self.api)
        for i, kwargs in enumerate(({"email": "different@example.test"}, {"origin": "import"},
                       {"name": "Another"}, {})):
            zone = self.owner.post("zones", {"name": self.id() + str(i)}, 201)["id"]
            other = self.owner.in_zone(zone)
            self.person(other, **kwargs)
            if not kwargs:
                self.person(other)
            result = self.owner.post(GRAPH, dict(a, zoneIds=[self.zone, zone]))
            self.assertEqual(len(result["members"]), 1)

    def test_only_explicit_owner_zones(self):
        a, _, _ = self.person(self.api)
        request = dict(a, zoneIds=[self.zone])
        self.public.post(GRAPH, request, 401)
        self.other.post(GRAPH, request, 404)
        self.other.post(ISOLATION, dict(a, isolated=True), 404)
        for zones in ([], [self.personal], [self.zone, self.zone]):
            self.owner.post(GRAPH, dict(request, zoneIds=zones), 400)
        self.owner.post(GRAPH, dict(request, depth=4), 400)
        self.owner.post(GRAPH, dict(request, zoneIds=[self.zone, a["personId"]]), 404)
        self.owner.post(GRAPH, dict(request, includeInferred="yes"), 400)
        key = self.other.post("me/tokens", {"scope": "write"}, 201)
        token = self.public.as_token(key["token"])
        token.post(GRAPH, request, 403)
        token.post(ISOLATION, dict(a, isolated=True), 403)
        self.other.delete("me/tokens/" + key["id"])
