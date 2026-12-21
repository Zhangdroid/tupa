"""Private, content-free accounting for authenticated app and tool use."""

import json
from wire import Case


AUDIT = "me/access-audit"
GRANTS = "me/app-grants"


class AccessAudit(Case):
    def check(self, event, recipient, source, purpose, result, grant=None, app=None):
        self.assertGreater(event["seq"], 0)
        self.assertGreater(event["at"], 0)
        self.assertEqual(event, {
            "seq": event["seq"], "at": event["at"], "recipient": recipient,
            "source": source, "purpose": purpose, "result": result, "grantId": grant,
            "appId": app,
        })

    def test_evidence_once_per_read_filters_and_revocation(self):
        # Use a separate issuer to avoid competing with the owner grant tests.
        issuer = self.other
        zone = issuer.post("zones", {"name": "Audit evidence"}, 201)["id"]
        book = issuer.in_zone(zone).create("tupa.book", {"title": "Private reading"})
        app = "example.audit"
        spec = {"appId": app, "zoneId": zone, "allowMcp": True,
                "policy": {"kind": "book.title", "recordTypes": ["tupa.book"]}}
        grant = issuer.post(GRANTS, spec, 201)
        agent = self.public.as_token(grant["token"])
        path = AUDIT + "?grantId=" + grant["id"]
        self.assertEqual(issuer.get(path), {"version": 1, "items": []})
        agent.get(AUDIT, 403)
        agent.get("memory/evidence")
        agent.get("memory/evidence?path=private", 400)
        agent.rpc("list_evidence")
        first = issuer.get(path + "&limit=2")
        self.assertEqual(first["next"], first["items"][-1]["seq"])
        self.assertGreater(first["items"][0]["seq"], first["next"])
        self.check(first["items"][0], "evidence", "mcp", "book.title", "ok", grant["id"], app)
        self.check(first["items"][1], "evidence", "http", "book.title", "denied", grant["id"], app)
        issuer.delete(GRANTS + "/" + grant["id"])
        agent.get("memory/evidence", 401)
        last = issuer.get(path + "&before=" + str(first["next"]))
        self.assertNotIn("next", last)
        self.assertEqual(len(last["items"]), 1)
        self.check(last["items"][0], "evidence", "http", "book.title", "ok", grant["id"], app)
        full = issuer.get(path + "&appId=" + app)
        self.assertEqual(full["items"], first["items"] + last["items"])
        self.assertEqual(issuer.get(path + "&appId=other.app")["items"], [])
        self.assertEqual(self.owner.get(path)["items"], [])
        for sensitive in (book["id"], zone, "Private reading", "path=private"):
            self.assertNotIn(sensitive, json.dumps(full))
        self.assertFalse(grant["token"] in json.dumps(full))
        no_mcp = issuer.post(GRANTS, {**spec, "allowMcp": False}, 201)
        self.public.as_token(no_mcp["token"]).rpc(status=403)
        event = issuer.get(AUDIT + "?grantId=" + no_mcp["id"])["items"][0]
        self.check(event, "evidence", "mcp", "book.title", "denied", no_mcp["id"], app)

    def test_tools_hide_arguments_and_credentials(self):
        issued = self.owner.post("me/tokens", {
            "zoneId": self.zone, "scope": "read", "label": "Personal device name",
        }, 201)
        client = self.public.as_token(issued["token"])
        self.public.get(AUDIT, 401)
        client.get(AUDIT, 403)
        client.rpc("search", {"q": "confidential search"})
        client.rpc("get_record", {"id": self.zone})
        page = self.owner.get(AUDIT + "?grantId=" + issued["id"])
        self.assertEqual(len(page["items"]), 2)
        self.check(page["items"][0], "read", "mcp", "get_record", "denied", issued["id"])
        self.check(page["items"][1], "read", "mcp", "search", "ok", issued["id"])
        for sensitive in (self.zone, "Personal device name", "confidential search"):
            self.assertNotIn(sensitive, json.dumps(page))
        self.assertFalse(issued["token"] in json.dumps(page))
        self.owner.rpc("list_records")
        self.check(self.owner.get(AUDIT + "?limit=1")["items"][0],
                   "session", "mcp", "list_records", "ok")
        for invalid in ("limit=101", "limit=0", "limit=1&limit=2", "before=0", "before=abc",
                        "grantId=*", "appId=*", "user=other", "zoneId=" + self.zone):
            self.owner.get(AUDIT + "?" + invalid, 400)

    def test_participant_access_visible_only_to_the_issuer(self):
        person = self.api.create("tupa.participant", {"name": "Private guest"})
        invite = self.owner.post("shares", {"zoneId": self.zone, "label": "Member"}, 201)
        claim = self.public.post("shares/claim", {
            "invitation": invite["invitation"], "name": "Guest",
        }, 201)
        self.owner.post("shares/" + invite["id"] + "/approve", {"code": claim["code"]}, 204)
        binding = self.owner.post("me/bindings", {
            "zoneId": self.zone, "participantId": person["id"], "contactId": invite["id"],
        }, 201)
        guest = self.public.as_token(claim["accessToken"])
        proof = guest.post("shared/bindings/" + binding["id"] + "/prove",
                           {"challenge": binding["challenge"]})
        self.other.post("me/bindings/" + binding["id"] + "/accept", proof, 204)
        purpose = "places.visits.v1"
        self.owner.post("me/projection-policy", {
            "zoneId": self.zone, "purpose": purpose, "enabled": True,
        }, 204)
        app = "example.private"
        grant = self.other.post("me/projection-grants", {
            "bindingId": binding["id"], "purpose": purpose, "appId": app,
        }, 201)
        reader = self.public.as_token(grant["token"])
        reader.get(AUDIT, 401)
        reader.get("projections")
        reader.get("projections?participantId=" + person["id"], 400)
        page = self.other.get(AUDIT + "?appId=" + app)
        self.assertEqual(len(page["items"]), 2)
        self.check(page["items"][0], "projection", "http", purpose, "denied", grant["id"], app)
        self.check(page["items"][1], "projection", "http", purpose, "ok", grant["id"], app)
        self.assertEqual(self.owner.get(AUDIT + "?grantId=" + grant["id"])["items"], [])
        self.assertEqual(self.owner.get(AUDIT + "?appId=" + app)["items"], [])
        for sensitive in (self.zone, person["id"], binding["id"], grant["scope"], "Private guest"):
            self.assertNotIn(sensitive, json.dumps(page))
        self.assertFalse(grant["token"] in json.dumps(page))
