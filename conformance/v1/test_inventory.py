"""The owner sees everything they keep, in every zone, and nobody else does."""

import hashlib
import secrets
from wire import Case


DATA = "me/data"
RECORDS = DATA + "/records"
BIN = DATA + "/bin"


class Inventory(Case):
    def account(self, name):
        email = name + "@example.test"
        invite = self.owner.post("auth/invites", {"email": email}, 201)
        account = self.public.post("auth/register", {
            "email": email, "password": secrets.token_hex(24), "invite": invite["token"],
        }, 201)
        return self.public.as_token(account["accessToken"]), account["zoneId"]

    def test_a_trip_lies_on_its_first_day(self):
        user, _ = self.account("trip-days")
        trip = user.post("zones", {"name": "Porto"}, 201)["id"]
        user.in_zone(trip).create("tupa.trip", {
            "title": "Porto", "tripV1": {"startDay": "2026-01-20", "endDay": "2026-01-22"},
        })
        page = user.post(RECORDS, {"view": "things"})
        self.assertEqual([item["occurred"] for item in page["items"]],
                         ["2026-01-20T00:00:00.000Z"])

    def test_a_name_comes_before_a_mention(self):
        user, home = self.account("by-name")
        note = lambda title, content, month: user.in_zone(home).create("tupa.note", {
            "title": title, "content": content, "occurredAt": "2026-0%d-01T00:00:00Z" % month,
        })["id"]
        named = [note("Passport", "In the drawer", 1), note("Passport photos", "Four", 2)]
        said = [note("Packing", "Passport, tickets", 3), note("To do", "Renew the passport", 4)]
        note("Tea", "Green", 5)
        newest = list(reversed(said)), list(reversed(named))
        ids = lambda page: [item["record"]["id"] for item in page["items"]]
        self.assertEqual(ids(user.post(RECORDS, {"q": "passport"})), newest[0] + newest[1])
        self.assertEqual(ids(user.post(RECORDS, {"q": "PASSPORT", "by": "name"})),
                         newest[1] + newest[0])

        # The pages hold the same list, also where the names end.
        paged, after = [], None
        while True:
            page = user.post(RECORDS, {
                "q": "passport", "by": "name", "limit": 1, **({"after": after} if after else {}),
            })
            paged += ids(page)
            after = page["next"]
            if not after:
                break
        self.assertEqual(paged, newest[1] + newest[0])

    def test_overview_lists_filters_and_boundaries(self):
        user, home = self.account("inventory")
        old = user.in_zone(home).create("tupa.note", {
            "title": "Packing list", "content": "Umbrella", "occurredAt": "2026-01-01T00:00:00Z",
        })
        new = user.in_zone(home).create("tupa.note", {
            "title": "Gift ideas", "content": "Tea", "occurredAt": "2026-02-01T00:00:00Z",
        })
        trip = user.post("zones", {"name": "Lisbon"}, 201)["id"]
        header = user.in_zone(trip).create("tupa.trip", {"title": "Lisbon"})
        event = user.in_zone(trip).create("tupa.event", {
            "title": "Flight", "start": "2026-05-01T10:00:00Z",
        })

        overview = user.get(DATA)
        self.assertEqual(overview["version"], 1)
        zones = {zone["id"]: zone for zone in overview["zones"]}
        self.assertEqual(set(zones), {home, trip})
        self.assertEqual(zones[home]["types"], [{"type": "tupa.note", "count": 2}])
        self.assertTrue(zones[home]["personal"])
        self.assertIsNone(zones[home]["header"])
        self.assertEqual(zones[trip]["header"]["id"], header["id"])
        self.assertEqual(zones[trip]["people"], [])

        def ids(**query):
            page = user.post(RECORDS, query)
            return [item["record"]["id"] for item in page["items"]]

        # A trip is one thing. Its entries appear when they are asked for.
        self.assertEqual(set(ids(view="things")), {old["id"], new["id"], header["id"]})
        self.assertEqual(set(ids(view="entries", within=[{"zoneId": trip}])),
                         {header["id"], event["id"]})
        self.assertEqual(ids(view="things", types=["tupa.note"]), [new["id"], old["id"]])
        self.assertEqual(ids(view="things", q="UMBRELLA"), [old["id"]])
        self.assertEqual(ids(view="things", within=[]), [])

        # Words may stand anywhere in a record, but each of them has to.
        self.assertEqual(ids(view="things", q="umbrella packing"), [old["id"]])
        self.assertEqual(ids(view="things", q="umbrella tea"), [])
        # What the words may mean besides themselves is found too.
        january = {"from": "2026-01-01T00:00:00Z", "to": "2026-02-01T00:00:00Z"}
        self.assertEqual(ids(view="things", q="january", also={"during": [january]}), [old["id"]])
        self.assertEqual(ids(view="things", q="tea", also={"during": [january]}),
                         [new["id"], old["id"]])
        self.assertEqual(ids(view="things", q="x", also={"during": [january], "q": "tea"}), [])
        # A word with one slip finds what was meant, only when asked and only what is there.
        self.assertEqual(ids(view="things", q="umberlla packing"), [])
        self.assertEqual(ids(view="things", q="umberlla elephant", similar=True), [])
        page = user.post(RECORDS, {"view": "things", "q": "umberlla packing", "similar": True})
        self.assertEqual(page["meant"], "umbrella packing")
        self.assertEqual([item["record"]["id"] for item in page["items"]], [old["id"]])
        self.assertNotIn("meant", user.post(RECORDS, {"q": "umbrella", "similar": True}))
        # Only what has a file takes room worth a list.
        self.assertEqual(ids(view="entries", by="size"), [])

        # What was changed last comes first, wherever it stands and whenever it happened.
        user.in_zone(home).call(
            "PATCH", "records/" + old["id"], {"patch": {"title": "A longer packing list"}})
        changed = user.post(RECORDS, {"view": "entries", "by": "changed", "limit": 1})
        self.assertEqual([item["record"]["id"] for item in changed["items"]], [old["id"]])
        self.assertNotEqual(changed["items"][0]["occurred"], "2026-01-01T00:00:00.000Z")
        rest, after = [], changed["next"]
        while after:
            page = user.post(RECORDS, {
                "view": "entries", "by": "changed", "limit": 1, "after": after,
            })
            rest += [item["record"]["id"] for item in page["items"]]
            after = page["next"]
        self.assertEqual(len(rest), 3)
        self.assertEqual(set(rest), {new["id"], header["id"], event["id"]})

        # One at a time, the pages hold the same list without gaps or repeats.
        paged, after = [], None
        while True:
            page = user.post(RECORDS, {
                "view": "entries", "limit": 1, **({"after": after} if after else {}),
            })
            paged += [item["record"]["id"] for item in page["items"]]
            after = page["next"]
            if not after:
                break
        self.assertEqual(paged, ids(view="entries"))
        self.assertEqual(len(paged), 4)

        # Sharing shows with the name that the owner gave, until it ends.
        self.assertEqual(ids(view="things", shared=True), [])
        share = user.post("shares", {"zoneId": trip, "label": "Visitor"}, 201)
        people = {zone["id"]: zone["people"] for zone in user.get(DATA)["zones"]}
        self.assertEqual(people[home], [])
        self.assertEqual([person["name"] for person in people[trip]], ["Visitor"])
        self.assertEqual(ids(view="things", shared=True), [header["id"]])

        # So does a link that lets in anyone who holds it. Its secret stays out.
        invite = user.post("zones/" + trip + "/invites", {
            "label": "Lisbon in May", "app": "trip", "recordId": header["id"],
        }, 201)
        zone = next(zone for zone in user.get(DATA)["zones"] if zone["id"] == trip)
        self.assertEqual({(person["name"], person["state"]) for person in zone["people"]},
                         {("Visitor", "invited"), ("Lisbon in May", "link")})
        self.assertNotIn(invite["link"].split("#")[1], str(zone))

        # Naming a foreign zone reveals nothing, and only a login session may look.
        self.assertEqual(ids(view="entries", within=[{"zoneId": self.zone}]), [])
        other, _ = self.account("inventory-other")
        self.assertNotIn(trip, [zone["id"] for zone in other.get(DATA)["zones"]])
        token = user.post("me/tokens", {"scope": "write", "label": "Script"}, 201)
        script = self.public.as_token(token["token"])
        script.get(DATA, 403)
        script.post(RECORDS, {"view": "things"}, 403)
        self.public.get(DATA, 401)
        user.post(RECORDS, {"view": "everything"}, 400)
        self.assertNotIn(share["invitation"], str(user.get(DATA)))

    def test_repeated_files_are_scoped_before_counting_and_paging(self):
        user, home = self.account("copies")
        other, _ = self.account("other-copies")
        data = b"an original"
        key = hashlib.sha256(data).hexdigest()
        path = "assets/" + key
        for account in (user, other):
            account.call("PUT", path, data, 201)
            account.create("tupa.file", {"assetId": key, "title": "First"})
        query = {"view": "entries", "duplicates": "records", "by": "size", "limit": 1}
        self.assertEqual(user.post(RECORDS, query)["items"], [])
        second = user.create("tupa.file", {"assetId": key, "title": "Second"})
        first = user.post(RECORDS, query)
        last = user.post(RECORDS, {**query, "after": first["next"]})
        self.assertIsNone(last["next"])
        self.assertEqual({p["items"][0]["record"]["payload"]["title"] for p in (first, last)},
                         {"First", "Second"})
        zones = {**query, "duplicates": "zones", "limit": 10}
        self.assertEqual(user.post(RECORDS, zones)["items"], [])
        trip = user.post("zones", {"name": "Porto"}, 201)["id"]
        away = user.in_zone(trip)
        away.create("tupa.trip", {"title": "Porto"})
        away.call("PUT", path, data, 201)
        ticket = away.create("tupa.file", {"assetId": key, "title": "Ticket"})
        self.assertEqual(len(user.post(RECORDS, zones)["items"]), 3)
        self.assertEqual(user.post(RECORDS, {**zones, "within": [{"zoneId": home}]})["items"], [])
        self.assertEqual(user.post(RECORDS, {**query, "q": "Ticket"})["items"], [])
        away.delete("records/" + ticket["id"], 200)
        self.assertEqual(user.post(RECORDS, zones)["items"], [])
        user.delete("records/" + second["id"], 200)
        self.assertEqual(user.post(RECORDS, query)["items"], [])
        user.post(RECORDS, {"duplicates": True}, 400)

    def test_small_copies_stay_beside_their_original(self):
        user, home = self.account("thumbnails")
        original = b"original " * 1000
        path = "assets/" + hashlib.sha256(original).hexdigest()
        small = path + "/thumbnail"
        first, second = b"\xff\xd8\xff\x01", b"\xff\xd8\xff\x02"
        user.call("PUT", small, first, 404)
        user.call("PUT", path, original, 201)
        photo = user.create("tupa.photo", {"assetId": path[7:], "mime": "image/jpeg"})

        def item():
            return user.post(RECORDS, {"view": "things", "types": ["tupa.photo"]})["items"][0]

        self.assertEqual((item()["record"]["id"], item()["thumbnail"]), (photo["id"], False))
        user.get(small, 404)
        user.call("PUT", small, b"not a picture", 415)
        user.call("PUT", small, first, 204)
        # The original never changes, so neither does its copy.
        user.call("PUT", small, second, 204)
        self.assertEqual(user.get(small), first)
        self.assertEqual(user.get(path), original)
        self.assertTrue(item()["thumbnail"])
        other, _ = self.account("thumbnails-other")
        other.in_zone(home).get(small, 404)
        token = user.post("me/tokens", {"scope": "read", "label": "Reader"}, 201)
        self.public.as_token(token["token"]).call("PUT", small, second, 403)

        loose = b"unreferenced " * 1000
        path = "assets/" + hashlib.sha256(loose).hexdigest()
        user.call("PUT", path, loose, 201)
        user.call("PUT", path + "/thumbnail", first, 204)
        user.delete(path)
        user.get(path + "/thumbnail", 404)

    def test_bin_breaks_deletion_time_ties_by_server_order_across_zones(self):
        user, home = self.account("bin-order")
        trip = user.post("zones", {"name": "Lisbon"}, 201)["id"]
        note = user.in_zone(home).create("tupa.note", {"title": "Pack", "content": "Socks"})
        header = user.in_zone(trip).create("tupa.trip", {"title": "Lisbon"})
        first, last = sorted([note, header], key=lambda item: item["id"], reverse=True)
        stamp = max(int(item["updatedAt"][:13]) for item in (note, header)) + 5000
        for item in (first, last):
            edit = {"op": item["id"], "id": item["id"], "deleted": True,
                    "clock": f"{stamp:013d}-000000-{item['id']}", "expected": item["updatedAt"]}
            user.in_zone(item["zoneId"]).post("sync", {"operations": [edit]})
        page = user.post(BIN, {"limit": 1})
        self.assertEqual(page["items"][0]["record"]["id"], last["id"])
        rest = user.post(BIN, {"limit": 1, "after": page["next"]})
        self.assertEqual(rest["items"][0]["record"]["id"], first["id"])
        self.assertEqual(page["items"][0]["occurred"], rest["items"][0]["occurred"])
        self.assertIsNone(rest["next"])

    def test_bin_brings_back_and_erases(self):
        user, home = self.account("bin")
        mine = user.in_zone(home)
        original = b"a ticket " * 100
        path = "assets/" + hashlib.sha256(original).hexdigest()
        mine.call("PUT", path, original, 201)
        ticket = mine.create("tupa.file", {
            "title": "Secret ticket", "assetId": path[7:], "mime": "application/pdf",
        })
        trip = user.post("zones", {"name": "Lisbon"}, 201)["id"]
        header = user.in_zone(trip).create("tupa.trip", {"title": "Lisbon"})
        event = user.in_zone(trip).create("tupa.event", {
            "title": "Flight", "start": "2026-05-01T10:00:00Z",
        })

        def ids(**query):
            page = user.post(BIN, query)
            return [item["record"]["id"] for item in page["items"]]

        def erase(client, zone, record, status=200):
            return client.post(DATA + "/erase", {"zoneId": zone, "id": record["id"]}, status)

        # Only what is deleted can be erased, so nothing is lost in one step.
        self.assertEqual(ids(), [])
        erase(user, home, ticket, 404)
        user.in_zone(trip).delete("records/" + event["id"], 200)
        self.assertEqual(ids(), [])
        user.in_zone(trip).delete("records/" + header["id"], 200)

        # The size is that of what is kept, as the counts are, and leaves out the bin.
        def files():
            zone = next(zone for zone in user.get(DATA)["zones"] if zone["id"] == home)
            return zone["files"], zone["bytes"]

        self.assertEqual(files(), (1, len(original)))
        mine.delete("records/" + ticket["id"], 200)
        self.assertEqual(files(), (0, 0))
        self.assertEqual(ids(), [ticket["id"], header["id"]])
        self.assertEqual(ids(zoneId=trip), [header["id"], event["id"]])
        zone = next(zone for zone in user.get(DATA)["zones"] if zone["id"] == trip)
        self.assertEqual((zone["header"], zone["types"]), (None, []))

        # Nobody else reaches it, with any kind of key.
        other, _ = self.account("bin-other")
        self.assertEqual(other.post(BIN, {})["items"], [])
        erase(other, home, ticket, 404)
        script = self.public.as_token(
            user.post("me/tokens", {"scope": "write", "label": "Script"}, 201)["token"])
        script.post(BIN, {}, 403)
        erase(script, home, ticket, 403)

        while not erase(user, home, ticket)["done"]:
            pass
        self.assertEqual(ids(), [header["id"]])
        erase(user, home, ticket, 404)
        mine.get(path, 404)
        feed = mine.get("sync?cursor=0&limit=100")
        self.assertNotIn("Secret ticket", str(feed))
        last = [item["record"] for item in feed["items"] if item["record"]["id"] == ticket["id"]]
        self.assertEqual([(one["deleted"], one["payload"]) for one in last], [(True, {})])

        empty = user.in_zone(trip).create("example.travel.directory", {})
        while not erase(user, trip, header)["done"]:
            pass
        self.assertEqual(ids(), [])
        self.assertNotIn("Flight", str(user.in_zone(trip).get("sync?cursor=0&limit=100")))
        self.assertTrue(user.in_zone(trip).get("records/" + empty["id"])["deleted"])
