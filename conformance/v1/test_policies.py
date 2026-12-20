"""Ongoing app grants are explicit, read-only and limited to structured facts."""

import json
from wire import Case


class AppPolicies(Case):
    def setUp(self):
        super().setUp()
        self.policy = {"kind": "event.time", "recordTypes": ["tupa.booking"]}
        self.spec = {"appId": "example.trips", "zoneId": self.zone, "policy": self.policy}

    def issue(self, **changes):
        grant = self.owner.post("me/app-grants", {**self.spec, **changes}, 201)
        app = self.public.as_token(grant.pop("token"))
        self.assertIn(grant, self.owner.get("me/app-grants")["items"])
        return app, grant["id"]

    def test_only_live_structured_times_in_the_granted_zone_and_types(self):
        reader, _ = self.issue()
        self.assertEqual(reader.get("memory/evidence"), {"version": 1, "items": []})
        payload = {"title": "Private stay", "start": "2027-03-01T13:00:00+02:00",
                   "body": "Private code 8912", "location": {"lat": 35, "lng": 22}}
        booking = self.api.create("tupa.booking", payload)
        self.api.create("tupa.booking", {"title": "Booking on March 2, 2027 at 2 PM"})
        self.api.create("tupa.booking", {**payload, "status": "cancelled"})
        self.api.create("tupa.event", payload)
        self.api.create("tupa.email", {**payload, "subject": "Booking", "from": "host@example.test"})
        self.owner.create("tupa.booking", payload)
        self.owner.settle()
        self.api.settle()
        page = reader.get("memory/evidence")
        self.assertEqual(set(page), {"version", "items"})
        self.assertEqual(len(page["items"]), 1)
        item = page["items"][0]
        self.assertEqual(set(item), {"ref", "value"})
        self.assertEqual(item["value"], "2027-03-01T11:00:00.000Z")
        ref = item["ref"]
        self.assertEqual(ref, {"version": 1, "zoneId": self.zone, "recordId": booking["id"],
                               "kind": "event.time", "anchor": "event.start", "method": "field",
                               "revision": ref["revision"], "digest": ref["digest"]})
        self.assertRegex(ref["digest"], r"^[a-f0-9]{64}$")
        self.assertNotRegex(json.dumps(page), "code 8912|Private|host@example|Booking")

        fixed = self.owner.post("me/app-grants", {
            "appId": "example.once", "zoneId": self.zone, "sources": [ref],
        }, 201)
        pinned = self.public.as_token(fixed["token"])
        self.assertEqual(pinned.get("memory/evidence"), page)
        pinned.get("memory/evidence?limit=1", 400)
        self.owner.post("me/app-grants", {**self.spec, "sources": [ref]}, 400)
        path = "records/" + booking["id"]
        self.api.call("PATCH", path, {"patch": {"start": "2027-03-02T12:00:00Z"}})
        self.api.settle()
        self.assertEqual(pinned.get("memory/evidence")["items"], [])
        latest = reader.get("memory/evidence")["items"][0]
        self.assertEqual(latest["value"], "2027-03-02T12:00:00.000Z")
        self.assertNotEqual(latest["ref"]["revision"], ref["revision"])
        self.api.delete(path, 200)
        self.assertEqual(reader.get("memory/evidence")["items"], [])

    def test_reject_broad_policies_and_caller_controlled_filters(self):
        for invalid in ({"kind": "excerpt"}, {"recordTypes": []}, {"recordTypes": ["*"]},
                        {"recordTypes": ["tupa.email"]}, {"recordTypes": ["tupa.booking"] * 2},
                        {"recordTypes": ["tupa.booking", "tupa.note"]}, {"method": "text"}):
            self.owner.post("me/app-grants", {**self.spec, "policy": {**self.policy, **invalid}}, 400)
        self.other.post("me/app-grants", self.spec, 404)
        reader, _ = self.issue()
        for query in ("scope=all", "q=secret", "type=tupa.email", "limit=21", "limit=0",
                      "limit=1&limit=2", "after=bad"):
            reader.get("memory/evidence?" + query, 400)
        reader.in_zone(self.personal).get("memory/evidence", 403)
        for path in ("records", "assets", "sync", "search", "me/app-grants"):
            reader.get(path, 403)
        reader.post("memory/search", {"q": "secret"}, 403)
        reader.post("me/app-grants", self.spec, 403)
        reader.rpc(status=403)

    def test_paging_over_http_and_opted_in_mcp_rechecks_revocation(self):
        start = "2027-03-02T10:00:00Z"
        event = self.api.create("tupa.event", {"title": "Hidden event", "start": start})
        self.api.create("tupa.booking", {"title": "Private stay", "start": start})
        reminder = self.api.create("tupa.reminder", {"title": "Private alarm", "due": start})
        self.api.settle()
        agent, grant = self.issue(allowMcp=True, policy={
            "kind": "event.time", "recordTypes": ["tupa.event", "tupa.reminder"],
        })
        self.assertEqual([t["name"] for t in agent.rpc()["result"]["tools"]], ["list_evidence"])
        ids = sorted([event["id"], reminder["id"]])
        first = agent.get("memory/evidence?limit=1")
        self.assertEqual(first["next"], ids[0])
        following = "memory/evidence?limit=1&after=" + first["next"]
        last = agent.get(following)
        self.assertNotIn("next", last)
        self.assertEqual([item["ref"]["recordId"] for item in first["items"] + last["items"]], ids)
        for args, expected in (({"limit": 1}, first), ({"limit": 1, "after": first["next"]}, last)):
            rpc = agent.rpc("list_evidence", args)
            self.assertNotRegex(json.dumps(rpc), "Private|Hidden")
            self.assertEqual(json.loads(rpc["result"]["content"][0]["text"]), expected)
        self.owner.delete("me/app-grants/" + grant)
        agent.get(following, 401)
        agent.rpc("list_evidence", {"after": first["next"]}, 401)
