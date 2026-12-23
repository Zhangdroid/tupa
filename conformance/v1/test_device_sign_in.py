"""Apps on one device share a sign-in and end it together."""

import json
import secrets
from wire import Case

OPEN = "auth/device/session"


class DeviceSignIn(Case):
    def sign_in(self, email):
        login = {"email": email, "password": secrets.token_hex(24)}
        invite = self.owner.post("auth/invites", {"email": email}, 201)
        pair = self.public.post("auth/register", {**login, "invite": invite["token"]}, 201)
        device = self.public.as_token(pair["accessToken"])
        key = device.post("auth/device", {"label": "Phone"}, 201)["deviceKey"]
        return login, pair, key

    def app(self, key):
        return self.public.as_token(self.public.post(OPEN, {"deviceKey": key})["accessToken"])

    def test_apps_keep_separate_access_until_one_signs_out(self):
        login, pair, key = self.sign_in("device-shared@example.test")
        self.assertRegex(key, r"^device_[0-9a-f]{64}$")
        self.public.post("auth/refresh", {"refreshToken": pair["refreshToken"]}, 401)
        trip, photos = self.app(key), self.app(key)
        self.assertEqual(trip.get("me")["zoneId"], pair["zoneId"])
        self.assertEqual(photos.get("me"), trip.get("me"))
        sessions = trip.get("me/sessions")
        self.assertEqual([(row["label"], row["current"]) for row in sessions["items"]],
                         [("Phone", True)])
        self.assertNotRegex(json.dumps(sessions), r"[a-f0-9]{64}")
        other = self.public.as_token(self.public.post("auth/login", login)["accessToken"])
        photos.post("auth/logout", {}, 204)
        for app in (trip, photos):
            app.get("me", 401)
        self.public.post(OPEN, {"deviceKey": key}, 401)
        other.get("me")

    def test_only_a_login_can_become_a_shared_sign_in(self):
        _, _, key = self.sign_in("device-limits@example.test")
        app = self.app(key)
        app.post("auth/device", {}, 409)
        token = app.post("me/tokens", {"scope": "write"}, 201)["token"]
        self.public.as_token(token).post("auth/device", {}, 403)
        self.public.as_token(key).get("me", 401)
        self.public.post("auth/device", {}, 401)
        self.public.post(OPEN, {}, 401)
        self.public.post(OPEN, {"deviceKey": "device_" + "0" * 64}, 401)
        self.public.post(OPEN, {"deviceKey": "short"}, 400)

    def test_a_new_password_ends_the_shared_sign_in(self):
        login, _, key = self.sign_in("device-password@example.test")
        app = self.app(key)
        app.post("me/password", {"currentPassword": login["password"],
                                 "password": secrets.token_hex(24)}, 204)
        app.get("me", 401)
        self.public.post(OPEN, {"deviceKey": key}, 401)

    def test_a_code_signs_in_one_more_device(self):
        _, _, key = self.sign_in("device-pair@example.test")
        app = self.app(key)
        code = app.post("auth/device/pair", {}, 201)["code"]
        self.public.post("auth/device/pair", {}, 401)
        self.public.post("auth/device/claim", {"code": "pair_" + "0" * 64}, 400)
        claimed = self.public.post("auth/device/claim", {"code": code, "label": "Tablet"}, 201)
        self.assertNotEqual(claimed["deviceKey"], key)
        self.public.post("auth/device/claim", {"code": code}, 400)
        tablet = self.app(claimed["deviceKey"])
        self.assertEqual(tablet.get("me"), app.get("me"))
        tablet.post("auth/logout", {}, 204)
        app.get("me")

    def test_a_browser_can_keep_the_claimed_key_in_a_cookie(self):
        _, _, key = self.sign_in("device-browser@example.test")
        code = self.app(key).post("auth/device/pair", {}, 201)["code"]
        # Looking whose code it is leaves it unused.
        for _ in range(2):
            found = self.public.post("auth/device/preview", {"code": code})
            self.assertEqual(found["email"], "device-browser@example.test")
        wrong = self.public.post("auth/device/preview", {"code": "pair_" + "0" * 64}, 400)
        claimed = self.public.post("auth/device/claim", {"code": code, "cookie": True}, 201)
        self.assertEqual(list(claimed), ["expiresAt"])
        self.public.post("auth/device/claim", {"code": code, "cookie": True}, 400)
        self.assertEqual(self.public.post("auth/device/preview", {"code": code}, 400), wrong)
