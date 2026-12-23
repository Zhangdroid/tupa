"""People who join a zone of someone else with their own account on the same server."""

import secrets

from wire import Case

PASSWORD = secrets.token_hex(24)


class Members(Case):
    def setUp(self):
        super().setUp()
        self.header = self.api.create("tupa.trip", {"title": "Weekend"})

    def invite(self, **options):
        return self.owner.post("zones/" + self.zone + "/invites", {
            "label": "Weekend", "app": "trip", "recordId": self.header["id"], **options}, 201)

    @staticmethod
    def secret(invite):
        return invite["link"].split("/join#")[1]

    def account(self):
        return self.other.get("me")["id"]

    def test_one_link_creates_an_account_that_sees_one_zone_only(self):
        private = self.owner.post("zones", {"name": "Private " + self.zone}, 201)["id"]
        hidden = self.owner.in_zone(private).create("tupa.trip", {"title": "Hidden"})
        invite = self.invite()
        secret = self.secret(invite)
        shown = self.public.post("join/preview", {"secret": secret})
        self.assertEqual({key: shown[key] for key in ("label", "app", "role", "expires", "newAccounts")},
                         {"label": "Weekend", "app": "trip", "role": "edit",
                          "expires": invite["expires"], "newAccounts": True})
        self.assertNotIn("@", str(shown))

        account = {"email": self.zone + "@example.test", "password": PASSWORD, "name": "Guest"}
        self.public.post("auth/register", account, 403)
        self.public.post("auth/register", {**account, "join": secrets.token_hex(32)}, 404)
        pair = self.public.post("auth/register", {**account, "join": secret}, 201)
        joiner = self.public.as_token(pair["accessToken"])
        self.assertFalse(joiner.get("me")["admin"])
        joiner.post("auth/invites", {"email": "more@example.test"}, 403)

        self.assertEqual(joiner.get("me/records?type=tupa.trip")["items"], [])
        found = joiner.get("me/records?type=tupa.trip&shared=1")
        self.assertEqual([item["id"] for item in found["items"]], [self.header["id"]])
        self.assertEqual(found["zones"][self.zone]["role"], "edit")
        # The last change of each zone that this person can open, and of no other.
        self.assertEqual(found["latest"][self.zone],
                         joiner.in_zone(self.zone).get("sync?limit=100")["cursor"])
        self.assertNotIn(private, found["latest"])
        self.assertNotIn(self.personal, found["latest"])
        self.assertNotIn("latest", joiner.get("me/records?type=tupa.trip"))
        self.assertNotIn(self.zone, [zone["id"] for zone in joiner.get("zones")["items"]])
        joiner.in_zone(private).get("records", 404)
        joiner.in_zone(private).get("records/" + hidden["id"], 404)
        joiner.in_zone(self.personal).get("sync", 404)

        shared = joiner.in_zone(self.zone)
        added = shared.create("tupa.note", {"title": "Bring a map", "content": "Paper"})
        self.assertEqual(self.api.get("records/" + added["id"]), added)
        news = joiner.get("me/records?type=tupa.trip&shared=1")["latest"][self.zone]
        self.assertGreater(news, found["latest"][self.zone])
        shared.delete("records/" + self.header["id"], 403)
        for method, path, body in (("GET", "memory/status", None), ("GET", "export", None),
                                   ("POST", "zones/" + self.zone + "/invites",
                                    {"label": "x", "app": "trip", "recordId": self.header["id"]}),
                                   ("GET", "zones/" + self.zone + "/invites", None),
                                   ("PATCH", "zones/" + self.zone + "/members/" +
                                    joiner.get("me")["id"], {"role": "view"})):
            shared.call(method, path, body, (403, 404))

    def test_earlier_content_stays_with_the_owner(self):
        kept = self.api.create("tupa.note", {"title": "Plan", "content": "Earlier words"})
        self.api.call("PATCH", "records/" + kept["id"], {"patch": {"content": "Now"}})
        gone = self.api.post("records", {"type": "tupa.note", "source": "Private words",
                                          "payload": {"title": "Surprise", "content": "Hidden words"}}, 201)
        self.api.delete("records/" + gone["id"], 200)
        self.other.post("join", {"secret": self.secret(self.invite())})
        shared = self.other.in_zone(self.zone)

        feed = [item["record"] for item in shared.get("sync")["items"]]
        self.assertEqual([r["payload"]["content"] for r in feed if r["id"] == kept["id"]], ["Now"])
        self.assertEqual([(r["deleted"], r["payload"]) for r in feed if r["id"] == gone["id"]],
                         [(True, {})])
        hidden = next(r for r in feed if r["id"] == gone["id"])
        self.assertNotIn("source", hidden)
        self.assertEqual(set(hidden["clocks"]), {"deleted"})
        shared.get("records?deleted=1", 403)
        answers = [shared.get("records/" + gone["id"]),
                   shared.call("DELETE", "records/" + gone["id"]),
                   shared.post("sync", {"operations": [
                       {"id": gone["id"], "op": "01900000-0000-7000-8000-000000000001", "deleted": False}]})]
        self.assertNotIn("words", str(answers))
        self.assertTrue(self.api.get("records/" + gone["id"])["deleted"])

        # Someone who was there keeps the content, so that they can undo it.
        mine = shared.create("tupa.note", {"title": "Pack", "content": "Socks"})
        shared.delete("records/" + mine["id"], 200)
        self.assertEqual(shared.get("records/" + mine["id"])["payload"], mine["payload"])
        shared.call("PATCH", "records/" + mine["id"], {"deleted": False})
        self.assertEqual(self.api.get("records/" + mine["id"])["payload"], mine["payload"])

    def test_membership_visibility_uses_server_order_even_for_offline_deletions(self):
        before = self.api.create("tupa.note", {"title": "Before", "content": "Private"})
        during = self.api.create("tupa.note", {"title": "During", "content": "Shared"})

        def remove(item, stamp):
            edit = {"op": item["id"], "id": item["id"], "deleted": True,
                    "clock": f"{stamp:013d}-000000-{item['id']}"}
            self.api.post("sync", {"operations": [edit]})

        remove(before, int(before["updatedAt"][:13]) + 60000)
        self.other.post("join", {"secret": self.secret(self.invite())})
        remove(during, 1718712000000)
        shared = self.other.in_zone(self.zone)
        page = {entry["record"]["id"]: entry["record"] for entry in shared.get("sync")["items"]}
        for item, payload in ((before, {}), (during, during["payload"])):
            self.assertTrue(page[item["id"]]["deleted"])
            self.assertEqual(page[item["id"]]["payload"], payload)
            self.assertEqual(shared.get("records/" + item["id"]), page[item["id"]])

    def test_viewers_read_and_only_the_owner_changes_roles(self):
        secret = self.secret(self.invite(role="view"))
        joined = self.other.post("join", {"secret": secret})
        self.assertEqual(joined, {"zoneId": self.zone, "app": "trip", "role": "view"})
        self.assertEqual(self.other.post("join", {"secret": secret}), joined)
        self.assertEqual(self.owner.post("join", {"secret": secret})["role"], "owner")
        shared = self.other.in_zone(self.zone)
        self.assertEqual(shared.get("records/" + self.header["id"])["id"], self.header["id"])
        shared.create("tupa.note", {"title": "No", "content": "No"}, 403)
        members = "zones/" + self.zone + "/members"
        people = self.other.get(members)["items"]
        self.assertEqual([person["role"] for person in people], ["owner", "view"])
        self.assertNotIn("@", str([{**person, "name": ""} for person in people]))
        mine = members + "/" + self.account()
        self.other.call("PATCH", mine, {"role": "edit"}, 404)
        self.owner.call("PATCH", mine, {"role": "edit"}, 204)
        shared.create("tupa.note", {"title": "Yes", "content": "Yes"})

    def test_a_token_of_a_member_does_not_open_the_zone(self):
        self.other.post("join", {"secret": self.secret(self.invite())})
        token = self.other.post("me/tokens", {"zoneId": self.other.get("me")["zoneId"],
                                              "scope": "write"}, 201)["token"]
        self.public.as_token(token).in_zone(self.zone).get("records", (403, 404))
        self.public.as_token(token).post("join", {"secret": self.secret(self.invite())}, 403)

    def test_removal_ends_access_and_every_link(self):
        first, second = self.secret(self.invite()), self.secret(self.invite())
        self.other.post("join", {"secret": first})
        shared = self.other.in_zone(self.zone)
        cursor = shared.get("sync")["cursor"]
        mine = "zones/" + self.zone + "/members/" + self.account()
        self.owner.delete(mine)
        shared.get("records", 404)
        shared.get("sync?cursor=" + str(cursor), 404)
        self.assertNotIn(self.zone, self.other.get("me/records?type=tupa.trip&shared=1")["zones"])
        for secret in (first, second):
            self.other.post("join", {"secret": secret}, 404)
            self.public.post("join/preview", {"secret": secret}, 404)
        self.other.post("join", {"secret": self.secret(self.invite())})
        self.other.delete(mine)
        shared.get("records", 404)

    def test_links_are_bounded_and_the_personal_zone_has_none(self):
        self.owner.post("zones/" + self.personal + "/invites", {
            "label": "All", "app": "trip", "recordId": self.header["id"]}, 403)
        self.other.post("zones/" + self.zone + "/invites", {
            "label": "Weekend", "app": "trip", "recordId": self.header["id"]}, 404)
        for change in ({"days": 0}, {"days": 31}, {"role": "owner"}, {"app": "../x"}):
            self.owner.post("zones/" + self.zone + "/invites", {
                "label": "Weekend", "app": "trip", "recordId": self.header["id"], **change}, 400)
        invite = self.invite()
        listed = self.owner.get("zones/" + self.zone + "/invites")["items"]
        self.assertEqual([item["id"] for item in listed], [invite["id"]])
        self.assertNotIn(self.secret(invite), str(listed))
        self.owner.delete("zones/" + self.zone + "/invites/" + invite["id"])
        self.public.post("join/preview", {"secret": self.secret(invite)}, 404)

    def test_retry_after_membership_change_returns_current_content(self):
        self.other.post("join", {"secret": self.secret(self.invite())})
        shared = self.other.in_zone(self.zone)
        note = self.api.create("tupa.note", {"title": "Packing", "content": "Before"})
        edit = {"id": note["id"], "op": "01900000-0000-7000-8000-000000000083",
                "patch": {"title": "Packing list"}}
        shared.post("sync", {"operations": [edit]})
        self.owner.delete("zones/" + self.zone + "/members/" + self.account())
        current = self.api.call("PATCH", "records/" + note["id"], {"patch": {"content": "After"}})
        self.other.post("join", {"secret": self.secret(self.invite())})
        before = self.api.get("sync")
        self.assertEqual(shared.post("sync", {"operations": [edit]})["items"], [current])
        self.assertEqual(self.api.get("sync"), before)
