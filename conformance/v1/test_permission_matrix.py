"""Credential capabilities must stay separate even with identical labels and zones."""

import hashlib
import json
import secrets

from wire import Case


LABEL = "example.companion"
WATCH = "sync/watch?cursor=0&waitMs=0"

# Each credential is evaluated alone. The columns are the record, sync feed,
# watch, object bytes, owner inventory, evidence, projection, MCP list and
# proposal submission. A 401 means this route does not accept that bearer.
MATRIX = {
    "anonymous":  (401, 401, 401, 401, 401, 401, 401, 401, 401),
    "session":    (200, 200, 200, 200, 200, 403, 401, 200, 401),
    "read":       (200, 200, 200, 200, 403, 403, 401, 200, 401),
    "write":      (200, 200, 200, 200, 403, 403, 401, 200, 401),
    "guest":      (200, 200, 200, 200, 401, 403, 401, 403, 401),
    "direct":     (403, 403, 403, 403, 403, 200, 401, 403, 401),
    "mcp":        (403, 403, 403, 403, 403, 200, 401, 200, 401),
    "projection": (401, 401, 401, 401, 401, 401, 200, 401, 401),
    "proposal":   (401, 401, 401, 401, 401, 401, 401, 401, 201),
}


class PermissionMatrix(Case):
    def test_same_recipient_never_unions_capabilities(self):
        # An isolated issuer keeps all grant and token limits independent.
        email = "capabilities@example.test"
        invite = self.owner.post("auth/invites", {"email": email}, 201)
        pair = self.public.post("auth/register", {
            "email": email, "password": secrets.token_hex(24), "invite": invite["token"],
        }, 201)
        account = self.public.as_token(pair["accessToken"])
        zone = account.post("zones", {"name": "Selected"}, 201)["id"]
        other = account.post("zones", {"name": "Elsewhere"}, 201)["id"]
        session = account.in_zone(zone)
        alternate = account.in_zone(other)
        alternate.create("tupa.place", {"name": "HiddenPlace"})
        place = session.create("tupa.place", {"name": "PublicPlace", "address": "PrivateStreet"})
        note = session.create("tupa.note", {"title": "PrivateNote", "content": "PrivateBody"})
        path = "records/" + note["id"]
        data = b"private sample"
        asset = "assets/" + hashlib.sha256(data).hexdigest()
        session.call("PUT", asset, data, 201)
        session.create("tupa.file", {"title": "PrivateFile", "assetId": asset.split("/")[1]})

        clients = {"anonymous": self.public, "session": session}

        def issue(name, route, body):
            granted = account.post("me/" + route, body, 201)
            clients[name] = self.public.as_token(granted.pop("token"))
            return granted["id"]

        for name in ("read", "write"):
            issue(name, "tokens", {"zoneId": zone, "label": LABEL, "scope": name})
        recipient = {"appId": LABEL, "zoneId": zone}
        for name in ("direct", "mcp"):
            issue(name, "app-grants", {**recipient, "allowMcp": name == "mcp",
                  "policy": {"kind": "place.name", "recordTypes": ["tupa.place"]}})
        issue("proposal", "proposal-grants", {**recipient, "fields": ["title"], "recordId": note["id"]})
        person = session.create("tupa.participant", {"name": "PrivatePerson"})
        binding = account.post("me/bindings", {"zoneId": zone, "participantId": person["id"]}, 201)
        purpose = "places.visits.v1"
        account.post("me/projection-policy", {"zoneId": zone, "purpose": purpose, "enabled": True}, 204)
        issue("projection", "projection-grants", {
            "appId": LABEL, "purpose": purpose, "bindingId": binding["id"]})
        contact = account.post("shares", {"zoneId": zone, "role": "view", "label": LABEL}, 201)
        claimed = self.public.post("shares/claim", {"invitation": contact["invitation"], "name": LABEL}, 201)
        share = "shares/" + contact["id"]
        account.post(share + "/approve", {"code": claimed["code"]}, 204)
        account.post(share + "/grants", {"zoneId": other, "role": "edit"}, 204)
        clients["guest"] = self.public.as_token(claimed["accessToken"]).in_zone(zone)
        draft = {"requestId": place["id"], "patch": {"title": "PrivateDraft"}}
        paths = (path, "sync", WATCH, asset, "me/authorizations", "memory/evidence", "projections")
        self.assertEqual(set(clients), set(MATRIX))
        for kind, expected in MATRIX.items():
            actor = clients[kind]
            for route, status in zip(paths, expected):
                with self.subTest(credential=kind, surface=route.split("/")[0]):
                    value = actor.get(route, status)
                    if status != 200:
                        self.assertNotRegex(json.dumps(value), "PublicPlace|Private|HiddenPlace")
                    elif route == path:
                        self.assertEqual(value, note)
                    elif route == asset:
                        self.assertEqual(value, data)
                    elif route == "memory/evidence":
                        self.assertEqual([item["value"] for item in value["items"]], ["PublicPlace"])
                        self.assertNotRegex(json.dumps(value), "Private|HiddenPlace")
                    elif route == "projections":
                        self.assertEqual(value["items"], [])
                    elif route == "sync":
                        self.assertEqual(value["zoneId"], zone)
                        self.assertNotIn("HiddenPlace", json.dumps(value))
            with self.subTest(credential=kind, surface="MCP"):
                result = actor.rpc(status=expected[7])
                if expected[7] == 200:
                    tools = [row["name"] for row in result["result"]["tools"]]
                    self.assertEqual("create_note" in tools, kind == "write")
                    if kind == "mcp":
                        self.assertEqual(tools, ["list_evidence"])
                        content = json.dumps(actor.rpc("list_evidence"))
                        self.assertIn("PublicPlace", content)
                        self.assertNotRegex(content, "Private|HiddenPlace")
                    else:
                        self.assertNotIn("list_evidence", tools)
            with self.subTest(credential=kind, surface="proposal"):
                actor.post("ai/proposals", draft, expected[8])

        # Explicit zone headers must never turn a dedicated grant into a
        # credential for a second zone, even when the app also has an edit share.
        for kind in ("read", "write", "direct", "mcp"):
            outside = clients[kind].in_zone(other)
            for route in ("records", "sync", WATCH, asset, "memory/evidence"):
                outside.get(route, 403)
            outside.rpc(status=403)
        for target in (zone, other):
            clients["projection"].in_zone(target).get("projections", 403)
            clients["proposal"].in_zone(target).post("ai/proposals", draft, 403)
        for kind in ("read", "guest", "direct", "mcp", "projection", "proposal"):
            clients[kind].call("PATCH", path, {"patch": draft["patch"]}, MATRIX[kind][0]
                               if kind in ("projection", "proposal") else 403)
        self.assertEqual(session.get(path), note)
        self.assertNotIn("PrivateDraft", json.dumps(session.get("sync")))

        # Revoking the guest in one zone leaves the other zone and the
        # same-label app grants intact. Group revocation leaves PATs and guests.
        guest = clients["guest"]
        account.delete(share + "/grants/" + zone)
        for route in (path, "sync", WATCH, asset):
            guest.get(route, 403)
        guest.in_zone(other).create("tupa.task", {"title": "Guest edit"})
        clients["mcp"].rpc("list_evidence")
        account.post("me/authorizations/revoke", {"appId": LABEL}, 204)
        for kind in ("direct", "mcp"):
            clients[kind].get("memory/evidence", 401)
            clients[kind].rpc(status=401)
        clients["projection"].get("projections", 401)
        clients["proposal"].post("ai/proposals", draft, 401)
        guest.in_zone(other).get("sync")
        clients["write"].call("PATCH", path, {"patch": {"title": "Authorized"}})
        self.assertEqual(clients["read"].get(path)["payload"]["title"], "Authorized")
