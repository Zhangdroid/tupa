"""The same privacy and release checks apply to every registered projection."""

from wire import Case


class ProjectionContracts(Case):
    def test_grants_and_release_fields(self):
        zone = self.zone
        mine = self.api.create("tupa.participant", {"name": "Private"})["id"]
        other = self.api.create("tupa.participant", {"name": "Other"})["id"]
        binding = self.owner.post("me/bindings", {"zoneId": zone, "participantId": mine}, 201)
        book = self.api.create("tupa.book", {"title": "Guide", "author": "Private"})
        place = self.api.create("tupa.place", {"name": "Harbour", "address": "Private"})
        day = "2026-12-20"
        for subject in (mine, other):
            self.api.create("tupa.highlight", {"highlight": {
                "participantId": subject, "bookId": book["id"], "selected": True, "excerpt": "Line"}})
            self.api.create("tupa.visit", {"visit": {
                "participantId": subject, "placeId": place["id"], "selected": True, "day": day}})
            self.api.create("tupa.purchase", {"purchase": {"day": day, "currency": "EUR",
                            "title": "Private", "totalMinor": 41, "payer": subject,
                            "shares": [{"participant": subject, "minor": 41}]}})
        cases = {
            "books.highlights.v1": {"book": "Guide", "excerpt": "Line"},
            "places.visits.v1": {"place": "Harbour", "day": day},
            "finance.activity.v1": {"kind": "purchase", "currency": "EUR", "day": day,
                                     "spendingMinor": 41, "balanceDeltaMinor": 0, "cashDeltaMinor": -41},
        }
        for purpose, expected in cases.items():
            with self.subTest(purpose=purpose):
                policy = {"zoneId": zone, "purpose": purpose}
                self.owner.post("me/projection-policy", {**policy, "enabled": True}, 204)
                grant = self.owner.post("me/projection-grants", {"bindingId": binding["id"],
                                         "purpose": purpose, "appId": "example.review"}, 201)
                reader = self.public.as_token(grant["token"])
                page = reader.get("projections")
                [entry] = page["items"]
                self.assertEqual(page["purpose"], purpose)
                self.assertEqual(page["scope"], grant["scope"])
                for field in ("key", "revision"):
                    self.assertRegex(entry[field], r"^[0-9a-f]{64}$")
                self.assertEqual(entry, dict(expected, key=entry["key"], revision=entry["revision"]))
                self.assertEqual(reader.post("projections/delta", {"scope": grant["scope"]}),
                                 {**page, "removed": []})
                reader.in_zone(zone).get("projections", 403)
                self.owner.post("me/projection-policy", {**policy, "enabled": False}, 204)
                reader.get("projections", 401)
                reader.post("projections/delta", {"scope": grant["scope"]}, 401)
