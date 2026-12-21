"""Owner-managed authorization groups span issuers' named grants only."""

import json
import secrets
from concurrent.futures import ThreadPoolExecutor
from wire import Case


PATH = "me/authorizations"
REVOKE = PATH + "/revoke"
APP = "example.reader"


class Authorizations(Case):
    def test_group_visibility_revocation_race_and_unassigned_tokens(self):
        email = "auth-groups@example.test"
        invite = self.owner.post("auth/invites", {"email": email}, 201)
        account = self.public.post("auth/register", {
            "email": email, "password": secrets.token_hex(24), "invite": invite["token"],
        }, 201)
        user = self.public.as_token(account["accessToken"])
        zone = account["zoneId"]
        note = user.create("tupa.note", {"title": "Private", "content": "Hidden body"})
        other_zone = user.post("zones", {"name": "Work"}, 201)["id"]
        spec = {"zoneId": zone, "appId": APP, "allowMcp": True,
                "policy": {"kind": "place.name", "recordTypes": ["tupa.place"]}}
        first = user.post("me/app-grants", spec, 201)
        second = user.post("me/app-grants", {**spec, "zoneId": other_zone}, 201)
        similar = user.post("me/app-grants", {**spec, "appId": APP + ".extra"}, 201)
        pat = user.post("me/tokens", {"scope": "read", "label": APP}, 201)
        writer = self.public.as_token(pat["token"])
        draft = user.post("me/proposal-grants", {"appId": APP, "zoneId": zone,
                          "recordId": note["id"], "fields": ["content"]}, 201)
        agent = self.public.as_token(draft["token"])
        suggestion = {"requestId": note["id"], "patch": {"content": "Private draft"}}
        receipt = agent.post("ai/proposals", suggestion, 201)
        review = "me/proposals/" + receipt["id"]
        op = user.get(review)["expectedOp"]

        # A participant can delegate a view privately, even in the owner's zone.
        person = self.api.create("tupa.participant", {"name": "Private guest"})
        share = self.owner.post("shares", {"zoneId": self.zone, "label": "Visitor"}, 201)
        claim = self.public.post("shares/claim", {
            "invitation": share["invitation"], "name": "Guest",
        }, 201)
        self.owner.post("shares/" + share["id"] + "/approve", {"code": claim["code"]}, 204)
        link = self.owner.post("me/bindings", {
            "zoneId": self.zone, "contactId": share["id"], "participantId": person["id"],
        }, 201)
        guest = self.public.as_token(claim["accessToken"])
        proof = guest.post("shared/bindings/" + link["id"] + "/prove",
                           {"challenge": link["challenge"]})
        user.post("me/bindings/" + link["id"] + "/accept", proof, 204)
        purpose = "places.visits.v1"
        self.owner.post("me/projection-policy", {
            "zoneId": self.zone, "purpose": purpose, "enabled": True,
        }, 204)
        view = user.post("me/projection-grants", {
            "appId": APP, "bindingId": link["id"], "purpose": purpose,
        }, 201)
        reader = self.public.as_token(view["token"])
        inventory = user.get(PATH)
        self.assertEqual(inventory["version"], 1)
        self.assertEqual([group["appId"] for group in inventory["apps"]], [APP, APP + ".extra"])
        group = inventory["apps"][0]
        self.assertEqual({item["id"]: item["kind"] for item in group["grants"]}, {
            first["id"]: "evidence", second["id"]: "evidence",
            draft["id"]: "proposal", view["id"]: "projection",
        })
        self.assertEqual(inventory["personalTokens"], [{
            "id": pat["id"], "expiresAt": pat["expiresAt"], "scope": "read", "zoneId": None,
        }])
        for issued in (first, second, view, draft, pat):
            self.assertFalse(issued["token"] in json.dumps(inventory))
        self.assertNotRegex(json.dumps(inventory), "Private|Hidden|token|digest|scopeHash")
        self.assertNotIn(view["id"], json.dumps(self.owner.get(PATH)))
        self.owner.post(REVOKE, {"appId": APP}, 204)
        reader.get("projections")
        writer.get(PATH, 403)
        writer.post(REVOKE, {"appId": APP}, 403)
        agent.get(PATH, 401)
        for invalid in ({}, {"appId": "*"}, {"appId": APP, "zoneId": zone}, {"appId": None}):
            user.post(REVOKE, invalid, 400)
        self.assertEqual(user.get(PATH), inventory)
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda _: user.post(REVOKE, {"appId": APP}, 204), range(2)))
        for grant in (first, second):
            self.public.as_token(grant["token"]).get("memory/evidence", 401)
        agent.post("ai/proposals", suggestion, 401)
        user.post(review + "/approve", {"expectedOp": op}, 409)
        reader.get("projections", 401)
        writer.get("records")
        self.public.as_token(similar["token"]).get("memory/evidence")
        remaining = user.get(PATH)
        self.assertEqual(remaining["apps"], inventory["apps"][1:])
        self.assertEqual(remaining["personalTokens"], inventory["personalTokens"])
        events = user.get("me/audit")["events"]
        for grant in (first, second, view, draft):
            revocations = [e for e in events if e["action"].endswith("_revoked")
                           and e.get("device") == grant["id"]]
            self.assertEqual(len(revocations), 1)
        self.assertTrue(user.get("me/bindings")["items"])
        user.delete("me/tokens/" + pat["id"])
        self.assertEqual(user.get(PATH)["personalTokens"], [])
