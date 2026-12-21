"""A built-in declaration describes a capability without granting it."""

from wire import Case


PATH = "me/app-manifests"
BILLS = ["tupa.participant", "tupa.purchase", "tupa.repayment", "tupa.repaymentReversal"]
PLACES = {"kind": "evidence", "allowMcp": False,
          "policy": {"kind": "place.name", "recordTypes": ["tupa.place"]}}
BUILTINS = {
    "tupa.books": (["tupa.book", "tupa.highlight"], []),
    "tupa.home": (["tupa.task", *BILLS], []),
    "tupa.money": (["tupa.projectionNote"],
                   [{"kind": "projection", "purpose": "finance.activity.v1"}]),
    "tupa.notes": (["tupa.note"],
                   [{"kind": "projection", "purpose": "books.highlights.v1"}]),
    "tupa.places": (["tupa.place", "tupa.visit"],
                    [{"kind": "projection", "purpose": "places.visits.v1"}]),
    "tupa.trip": (["tupa.trip", "tupa.event", "tupa.booking", "tupa.task", "tupa.visit",
                   *BILLS], [PLACES]),
}


class AppManifests(Case):
    def test_static_read_only_catalog(self):
        self.public.get(PATH, 401)
        pat = self.other.post("me/tokens", {"scope": "read", "label": "tupa.trip"}, 201)
        self.public.as_token(pat["token"]).get(PATH, 403)
        self.note("Private entry")
        before = self.owner.get("me/authorizations")
        page = self.api.get(PATH)
        self.assertEqual(self.other.get(PATH), page)
        self.assertEqual(set(page), {"version", "items"})
        self.assertEqual(page["version"], 1)
        self.assertCountEqual([item["appId"] for item in page["items"]], list(BUILTINS))
        for item in page["items"]:
            self.assertEqual(set(item), {"version", "appId", "recordTypes", "requests"})
            self.assertEqual(item["version"], 1)
            records, requests = BUILTINS[item["appId"]]
            self.assertCountEqual(item["recordTypes"], records)
            self.assertCountEqual(item["requests"], requests)

        fake = {**page["items"][0], "entrypoint": "https://example.invalid/plugin.js"}
        self.owner.post(PATH, fake, (404, 405))
        self.owner.post("me/app-grants", fake, 400)
        self.assertEqual(self.owner.get(PATH), page)
        self.assertEqual(self.owner.get("me/authorizations"), before)
        self.other.delete("me/tokens/" + pat["id"])

    def test_explicit_consent_and_revocation(self):
        zone = self.other.post("zones", {"name": "Manifest source"}, 201)["id"]
        source = self.other.in_zone(zone)
        source.create("tupa.place", {"name": "Museum", "private": "Hidden"})
        source.create("tupa.trip", {"title": "Hidden trip"})
        source.settle()
        catalog = self.other.get(PATH)
        trip = next(item for item in catalog["items"] if item["appId"] == "tupa.trip")
        grant = self.other.post("me/app-grants", {
            "zoneId": zone, "appId": trip["appId"], "policy": trip["requests"][0]["policy"],
        }, 201)
        reader = self.public.as_token(grant["token"])
        self.assertEqual([i["value"] for i in reader.get("memory/evidence")["items"]], ["Museum"])
        reader.get(PATH, 403)
        reader.get("records", 403)
        reader.rpc(status=403)
        self.other.delete("me/app-grants/" + grant["id"])
        self.assertEqual(self.other.get(PATH), catalog)
        reader.get("memory/evidence", 401)
