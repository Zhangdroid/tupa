"""A person's photo and choices belong to the account and reach every device."""

import secrets
from wire import Case

# The smallest PNG: one transparent pixel.
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d"
    "49444154789c6360000002000001e221bc330000000049454e44ae426082")


class Profile(Case):
    def person(self, email):
        invite = self.owner.post("auth/invites", {"email": email}, 201)
        login = {"email": email, "password": secrets.token_hex(24)}
        self.public.post("auth/register", {**login, "invite": invite["token"]}, 201)
        return [self.public.as_token(self.public.post("auth/login", login)["accessToken"])
                for _ in range(2)]

    def test_a_photo_reaches_the_other_device_and_nobody_else(self):
        phone, laptop = self.person("profile-photo@example.test")
        self.assertIsNone(phone.get("me")["photo"])
        phone.get("me/photo", 404)
        saved = phone.call("PUT", "me/photo", PNG)["photo"]
        self.assertEqual(laptop.get("me")["photo"], saved)
        self.assertEqual(laptop.get("me/photo"), PNG)
        self.other.get("me/photo", 404)
        self.public.get("me/photo", 401)
        phone.call("PUT", "me/photo", b"<svg/>", 415)
        phone.call("PUT", "me/photo", PNG + bytes(256 * 1024), 413)
        self.assertEqual(laptop.get("me")["photo"], saved)
        laptop.delete("me/photo")
        self.assertIsNone(phone.get("me")["photo"])

    def test_settings_change_one_by_one(self):
        phone, laptop = self.person("profile-settings@example.test")
        self.assertEqual(phone.get("me/settings"), {"settings": {}})
        phone.call("PATCH", "me/settings", {"settings": {"colors": "dark", "trip.map": "apple"}})
        laptop.call("PATCH", "me/settings", {"settings": {"language": "en", "colors": None}})
        self.assertEqual(phone.get("me/settings"),
                         {"settings": {"language": "en", "trip.map": "apple"}})
        for wrong in ({"settings": {"No": "x"}}, {"settings": {"colors": 1}},
                      {"settings": {"colors": ""}}, {"colors": "dark"}):
            phone.call("PATCH", "me/settings", wrong, 400)
        token = phone.post("me/tokens", {"scope": "write"}, 201)["token"]
        self.public.as_token(token).get("me/settings", 403)
