"""Login identity is distinct from device labels and delegated access."""

import json
import secrets
from wire import Case


SESSIONS = "me/sessions"
IMPACT = "me/authorizations/impact"


class SessionInventory(Case):
    def test_revoke_one_rotated_login(self):
        email = "session-inventory@example.test"
        login = {"email": email, "password": secrets.token_hex(24), "device": "Laptop"}
        invite = self.owner.post("auth/invites", {"email": email}, 201)
        first = self.public.post("auth/register", {**login, "invite": invite["token"]}, 201)
        second = self.public.post("auth/login", login)
        user = self.public.as_token(first["accessToken"])
        sessions = user.get(SESSIONS)
        self.assertEqual(sessions["version"], 1)
        self.assertEqual(len(sessions["items"]), 2)
        self.assertEqual(sum(row["current"] for row in sessions["items"]), 1)
        for row in sessions["items"]:
            self.assertEqual(set(row), {"id", "device", "current", "createdAt", "accessExpiresAt",
                                        "expiresAt", "deviceSessions"})
            self.assertRegex(row["id"], r"^[a-f0-9]{32}$")
            self.assertEqual((row["device"], row["deviceSessions"]), ("Laptop", 2))
            self.assertLess(row["createdAt"], row["accessExpiresAt"])
            self.assertLessEqual(row["accessExpiresAt"], row["expiresAt"])
        self.assertNotRegex(json.dumps(sessions), r"[a-f0-9]{64}")
        one = next(row["id"] for row in sessions["items"] if row["current"])
        two = next(row["id"] for row in sessions["items"] if not row["current"])
        self.assertNotEqual(one, two)
        self.other.delete(SESSIONS + "/" + two)
        rotated = self.public.post("auth/refresh", {"refreshToken": second["refreshToken"]})
        device = self.public.as_token(rotated["accessToken"])
        current = next(row for row in device.get(SESSIONS)["items"] if row["current"])
        self.assertEqual(current["id"], two)
        pat = user.post("me/tokens", {"label": "Laptop", "scope": "read"}, 201)
        reader = self.public.as_token(pat["token"])
        reader.get(SESSIONS, 403)
        reader.delete(SESSIONS + "/" + one, 403)
        reader.post(IMPACT, {"appId": "example.app"}, 403)
        user.delete(SESSIONS + "/Laptop", 400)
        user.delete(SESSIONS + "/" + two)
        user.delete(SESSIONS + "/" + two)
        device.get("me", 401)
        self.public.post("auth/refresh", {"refreshToken": rotated["refreshToken"]}, 401)
        self.assertEqual([row["id"] for row in user.get(SESSIONS)["items"]], [one])
        revoked = [row["device"] for row in user.get("me/audit")["events"]
                   if row["action"] == "session_revoked"]
        self.assertEqual(revoked, [two])
        user.delete(SESSIONS + "/" + one)
        user.get(SESSIONS, 401)
        reader.get("records")

    def test_account_scoped_impact_is_a_read_only_snapshot(self):
        name = {"appId": "example.impact"}
        target = self.other.create("tupa.note", {"title": "Secret", "content": "Private"})
        zone = target["zoneId"]
        draft = self.other.post("me/proposal-grants", {
            **name, "zoneId": zone, "recordId": target["id"], "fields": ["title"]}, 201)
        agent = self.public.as_token(draft["token"])
        agent.post("ai/proposals", {"requestId": self.zone, "patch": {"title": "Draft"}}, 201)
        grant = self.other.post("me/app-grants", {
            **name, "zoneId": zone, "policy": {"kind": "place.name", "recordTypes": ["tupa.place"]},
        }, 201)
        old = self.other.get("me/authorizations")
        empty = {**name, "version": 1, "credentials": {"proposal": 0, "evidence": 0, "projection": 0},
                 "pendingProposals": 0, "privateReferences": 0}
        self.assertEqual(self.owner.post(IMPACT, name), empty)
        self.assertEqual(self.other.post(IMPACT, name), {
            **empty, "credentials": {"proposal": 1, "evidence": 1, "projection": 0},
            "pendingProposals": 1})
        self.assertEqual(self.other.get("me/authorizations"), old)
        self.other.post(IMPACT, {**name, "zoneId": zone}, 400)
        self.other.post("me/authorizations/revoke", name, 204)
        self.public.as_token(grant["token"]).get("memory/evidence", 401)
        self.assertEqual(self.other.post(IMPACT, name), empty)
