"""The administrator sees who has an account on the server, and can remove someone."""

import hashlib
import secrets

from wire import Case

PASSWORD = secrets.token_hex(24)


class People(Case):
    def setUp(self):
        super().setUp()
        self.header = self.api.create("tupa.trip", {"title": "Weekend"})
        self.invite = self.owner.post("zones/" + self.zone + "/invites", {
            "label": "Weekend", "app": "trip", "recordId": self.header["id"]}, 201)
        self.secret = self.invite["link"].split("/join#")[1]

    def register(self, name, status=201):
        pair = self.public.post("auth/register", {
            "email": name + "." + self.zone + "@example.test", "password": PASSWORD,
            "name": name, "join": self.secret}, status)
        if status != 201:
            return None
        person = self.public.as_token(pair["accessToken"])
        return person, person.get("me")["id"]

    def remove(self, person, status=204, password=None):
        return self.owner.call("DELETE", "me/people/" + person,
                               {"password": password or self.login["password"]}, status)

    def listed(self):
        return {item["id"]: item for item in self.owner.get("me/people")["items"]}

    def test_the_list_tells_who_and_how_much_but_not_what(self):
        guest, person = self.register("Guest")
        private = guest.post("zones", {"name": "Own " + self.zone}, 201)["id"]
        header = guest.in_zone(private).create("tupa.trip", {"title": "Hidden plan"})
        guest.post("zones/" + private + "/invites", {
            "label": "Hidden plan", "app": "trip", "recordId": header["id"]}, 201)
        people = self.listed()
        shown = people[person]
        self.assertEqual(set(shown), {"id", "name", "email", "admin", "createdAt", "photo", "face",
                                      "bytes", "sharing", "zones", "losing", "through",
                                      "leaving"})
        self.assertEqual(shown["losing"], [])
        self.assertEqual((shown["name"], shown["admin"], shown["bytes"], shown["sharing"],
                          shown["through"], shown["leaving"]),
                         ("Guest", False, 0, 0, self.zone, False))
        self.assertEqual([(zone["id"], zone["title"]) for zone in shown["zones"]],
                         [(self.zone, "Weekend")])
        self.assertNotIn("Hidden", str(people))
        self.assertTrue(people[self.owner.get("me")["id"]]["admin"])
        # An account from before keeps its own beginning.
        self.other.post("join", {"secret": self.secret})
        joined = self.listed()[self.other.get("me")["id"]]
        self.assertIsNone(joined["through"])
        self.assertIn(self.zone, [zone["id"] for zone in joined["zones"]])

    def test_the_list_names_what_goes_with_someone_only_when_shared(self):
        guest, person = self.register("Guest")
        links = {}
        for title in ("Picnic", "Secret party"):
            zone = guest.post("zones", {"name": title + " " + self.zone}, 201)["id"]
            header = guest.in_zone(zone).create("tupa.trip", {"title": title})
            links[title] = zone, guest.post("zones/" + zone + "/invites", {
                "label": title, "app": "trip", "recordId": header["id"]}, 201)["link"]
        self.assertEqual(self.listed()[person]["losing"], [])
        zone, link = links["Picnic"]
        self.owner.post("join", {"secret": link.split("/join#")[1]})
        people = self.listed()
        self.assertEqual(people[person]["losing"], [{"id": zone, "title": "Picnic"}])
        # Being in their trip does not turn it into one that they were let into.
        self.assertEqual([one["id"] for one in people[person]["zones"]], [self.zone])
        self.assertNotIn("Secret party", str(people))

    def test_only_the_administrator_signed_in_with_an_account(self):
        guest, person = self.register("Guest")
        other = self.other.get("me")["id"]
        guest.get("me/people", 403)
        guest.get("me/people/" + other + "/photo", 403)
        guest.call("DELETE", "me/people/" + other, {"password": PASSWORD}, 403)
        # The server's own tests cover a token of the administrator, whose number is limited here.
        token = guest.post("me/tokens", {"scope": "write"}, 201)["token"]
        self.public.as_token(token).get("me/people", 403)
        self.public.get("me/people", 401)
        self.assertIn(person, self.listed())

    def test_removal_erases_the_account_and_ends_the_links(self):
        guest, person = self.register("Guest")
        added = guest.in_zone(self.zone).create("tupa.note", {"title": "Map", "content": "Paper"})
        # Identical bytes belong to two independent accounts. Only the
        # departing person's copies and links should disappear.
        photo = b"shared photo fixture"
        path = "assets/" + hashlib.sha256(photo).hexdigest()
        guest.call("PUT", path, photo, 201)
        self.api.call("PUT", path, photo, 201)
        link = guest.post(path + "/downloads", {}, 201)["url"]
        self.assertEqual(self.public.get(link), photo)
        self.remove(person, 401, "wrong " + PASSWORD)
        self.remove(self.owner.get("me")["id"], 403)
        self.remove(hashlib.sha256(b"nobody").hexdigest(), 404)
        self.assertIn(person, self.listed())
        # Someone who left on their own still holds the link.
        guest.delete("zones/" + self.zone + "/members/" + person)
        self.remove(person)
        self.assertNotIn(person, self.listed())
        self.public.get(link, 404)
        self.assertEqual(self.api.get(path), photo)
        guest.get("me", 401)
        self.public.post("auth/login", {
            "email": "guest." + self.zone + "@example.test", "password": PASSWORD}, 401)
        self.register("Guest", 404)
        self.assertEqual(self.api.get("records/" + added["id"])["payload"], added["payload"])
        self.remove(person, 404)

    def test_custom_header_uses_only_text_labels(self):
        record = self.api.create("example.library.list", {"title": 42, "name": "Library"})
        invite = self.owner.post("zones/" + self.zone + "/invites", {
            "label": "Library", "app": "library", "recordId": record["id"]}, 201)
        self.other.post("join", {"secret": invite["link"].split("/join#")[1]})
        person = self.listed()[self.other.get("me")["id"]]
        self.assertIn((self.zone, "Library"), [(z["id"], z["title"]) for z in person["zones"]])
