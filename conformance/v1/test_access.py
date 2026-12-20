import json

from wire import Case


class Access(Case):
    def test_private_defaults_and_closed_registration(self):
        self.assertEqual(self.public.get("/health")["service"], "tupa-cloud")
        for path in ("records", "sync", "memory/status", "assets", "me"):
            self.public.get(path, 401)
        self.public.post("auth/register", {**self.login, "email": "closed@example.test"}, 403)
        self.assertTrue(self.owner.get("me")["admin"])
        self.assertFalse(self.other.get("me")["admin"])
        self.other.post("auth/invites", {"email": "blocked@example.test"}, 403)

    def test_rotate_once_and_logout_only_one_device(self):
        pair = self.public.post("auth/login", {**self.login, "device": "temporary"})
        old = {"refreshToken": pair["refreshToken"]}
        fresh = self.public.post("auth/refresh", old)
        self.assertTrue(fresh["accessToken"] != pair["accessToken"])
        self.public.post("auth/refresh", old, 401)
        self.public.as_token(pair["accessToken"]).get("me", 401)
        device = self.public.as_token(fresh["accessToken"])
        self.assertEqual(device.get("me")["zoneId"], self.personal)
        device.post("auth/logout", {}, 204)
        device.get("me", 401)
        self.owner.get("me")

    def test_zone_and_account_isolation(self):
        note = self.note()
        path = "records/" + note["id"]
        self.other.get(path, 404)
        self.other.in_zone(self.zone).get("records", 404)
        self.owner.get(path, 404)
        self.other.post("me/tokens", {"zoneId": self.zone}, 404)
        self.other.post("shares", {"zoneId": self.zone, "label": "Denied"}, 403)
        self.assertEqual(self.api.get(path), note)

    def test_scoped_token_http_and_mcp_revocation(self):
        self.owner.create("tupa.note", {"title": "privateMarker", "content": "orchid"})
        shared = self.note(content="orchid")
        self.owner.settle()
        self.api.settle()
        issued = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": "read"}, 201)
        app = self.public.as_token(issued["token"])
        self.assertEqual([z["id"] for z in app.get("zones")["items"]], [self.zone])
        app.in_zone(self.personal).get("records", 403)
        app.post("records", {}, 403)
        app.post("memory/search", {"q": "orchid", "scope": "all"}, 403)
        app.post("ai/invoke", {}, 403)
        app.post("me/tokens", {}, 403)
        self.assertNotIn("create_note", [t["name"] for t in app.rpc()["result"]["tools"]])
        rpc = app.rpc("search_memory", {"q": "orchid"})
        self.assertIn(shared["id"], json.dumps(rpc))
        self.assertNotIn("privateMarker", json.dumps(rpc))
        denied = app.rpc("search_memory", {"q": "orchid", "scope": "all"})
        self.assertTrue(denied["result"]["isError"])
        self.owner.delete("me/tokens/" + issued["id"])
        app.get("records", 401)
        app.rpc(status=401)

    def test_guest_approval_downgrade_and_revocation(self):
        self.owner.post("shares", {"zoneId": self.personal, "label": "Personal"}, 403)
        grant = {"zoneId": self.zone, "role": "edit"}
        invite = self.owner.post("shares", {**grant, "label": "Visitor"}, 201)
        claim = {"invitation": invite["invitation"], "name": "Guest"}
        issued = self.public.post("shares/claim", claim, 201)
        self.public.post("shares/claim", claim, 404)
        guest = self.public.as_token(issued["accessToken"]).in_zone(self.zone)
        guest.get("sync", 403)
        contact = "shares/" + invite["id"]
        self.owner.post(contact + "/approve", {"code": issued["code"]}, 204)
        note = guest.create("tupa.note", {"title": "Shared", "content": "One"})
        self.assertEqual(self.api.get("records/" + note["id"]), note)
        guest.in_zone(self.personal).get("records", 403)
        guest.post("memory/search", {"q": "Shared"}, 403)
        guest.rpc(status=403)
        self.owner.post(contact + "/grants", {**grant, "role": "view"}, 204)
        guest.post("records", {}, 403)
        self.assertEqual(guest.get("search?q=shared")["items"], [note])
        self.owner.delete(contact + "/grants/" + self.zone)
        for path in ("records", "search?q=shared", "sync", "records/" + note["id"]):
            guest.get(path, 403)

    def test_temporary_share_stays_read_only(self):
        spec = {"zoneId": self.zone, "label": "Preview", "temporary": True}
        invite = self.owner.post("shares", spec, 201)
        claim = {"invitation": invite["invitation"], "name": "Guest"}
        issued = self.public.post("shares/claim", claim, 201)
        self.assertNotIn("code", issued)
        guest = self.public.as_token(issued["accessToken"]).in_zone(self.zone)
        guest.get("records")
        guest.post("records", {}, 403)
        self.owner.delete("shares/" + invite["id"])
        guest.get("records", 403)

    def test_write_token_is_confined_to_one_zone(self):
        issued = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": "write"}, 201)
        writer = self.public.as_token(issued["token"])
        record = writer.create("tupa.note", {"title": "Scoped", "content": "Draft"})
        self.assertEqual(record["zoneId"], self.zone)
        self.assertNotIn("account", writer.get("storage"))
        writer.post("zones", {"name": "Denied"}, 403)
        writer.post("ai/invoke", {}, 403)
        writer.post("me/app-grants", {}, 403)
        writer.in_zone(self.personal).post("records", {}, 403)
        self.assertIn("create_note", [t["name"] for t in writer.rpc()["result"]["tools"]])

    def test_session_change_revokes_all_credential_kinds(self):
        import secrets
        email = "rotate@example.test"
        secret = secrets.token_hex(24)
        invitation = self.owner.post("auth/invites", {"email": email}, 201)
        registration = self.public.post("auth/register", {
            "email": email, "password": secret, "invite": invitation["token"],
        }, 201)
        user = self.public.as_token(registration["accessToken"])
        user.create("tupa.note", {"title": "Example", "content": "Orchid"})
        user.settle()
        hit = user.post("memory/search", {"q": "orchid"})["items"][0]
        grant = user.post("me/app-grants", {
            "appId": "example.viewer", "zoneId": registration["zoneId"],
            "sources": [hit["evidence"][0]["ref"]],
        }, 201)
        reader = self.public.as_token(grant["token"])
        token = self.public.as_token(user.post("me/tokens", {}, 201)["token"])
        reader.get("memory/evidence")
        token.get("records")
        user.post("me/password", {"currentPassword": secret, "password": secrets.token_hex(24)}, 204)
        user.get("me", 401)
        reader.get("memory/evidence", 401)
        token.get("records", 401)
        self.public.post("auth/refresh", {"refreshToken": registration["refreshToken"]}, 401)
        self.owner.get("me")

    def test_no_remote_inference_and_passkey_policy(self):
        models = self.owner.get("ai/models")["items"]
        self.assertFalse(any(model["requiresApproval"] for model in models))
        self.other.get("ai/models", 403)
        challenge = self.public.post("auth/passkeys/login/options", {})
        self.assertEqual(challenge["options"]["userVerification"], "required")
        self.assertTrue(challenge["options"]["challenge"])

    def test_public_contract_documents_protected_operations(self):
        paths = self.public.get("/openapi.json")["paths"]
        for path, method in (("/v1/sync", "post"), ("/v1/memory/search", "post"),
                             ("/v1/me/app-grants", "post"), ("/v1/memory/evidence", "get")):
            self.assertTrue(paths[path][method]["security"])
        self.assertEqual(self.public.get("schemas", 401)["error"], "unauthorized")
        note = self.api.get("schemas/tupa.note")
        self.assertEqual(note["schemaVersion"], 1)
        self.assertTrue({"title", "content"} <= set(note["payload"]["required"]))
