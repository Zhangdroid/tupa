"""Portable personal projection delta contract. Compare only public authorized fields."""

import json

from wire import Case


PATH = "projections/delta"


def metadata(page):
    return sorted([{"key": item["key"], "revision": item["revision"]}
                   for item in page["items"]], key=lambda entry: entry["key"])


class ProjectionDelta(Case):
    def setUp(self):
        super().setUp()
        self.person = self.api.create("tupa.participant", {"name": "Private"})["id"]
        self.other_person = self.api.create("tupa.participant", {"name": "Other"})["id"]
        self.binding = self.owner.post("me/bindings", {"zoneId": self.zone,
                                                       "participantId": self.person}, 201)["id"]

    def authorize(self, purpose):
        self.owner.post("me/projection-policy", {"zoneId": self.zone,
                                                 "purpose": purpose, "enabled": True}, 204)
        grant = self.owner.post("me/projection-grants", {"bindingId": self.binding,
                                                         "purpose": purpose, "appId": "example.app"}, 201)
        return self.public.as_token(grant.pop("token")), grant

    def test_financial_delta_ignores_private_edits(self):
        app, grant = self.authorize("finance.activity.v1")
        scope = grant["scope"]

        def purchase(amount, payer):
            return {"purchase": {"title": "hidden receipt", "day": "2026-12-20", "currency": "JPY",
                                 "totalMinor": amount, "payer": payer,
                                 "shares": [{"participant": payer, "minor": amount}]}}

        first = self.api.create("tupa.purchase", purchase(500, self.person))
        second = self.api.create("tupa.purchase", purchase(700, self.person))
        initial = app.get("projections")
        response = app.post(PATH, {"scope": scope})
        self.assertEqual(response, {**initial, "items": sorted(initial["items"], key=lambda item: item["key"]),
                                    "removed": []})
        prior = {"scope": scope, "since": initial["snapshot"], "known": metadata(initial)}
        empty = {**initial, "items": [], "removed": []}
        self.assertEqual(app.post(PATH, prior), empty)
        self.api.create("tupa.purchase", purchase(800, self.other_person))
        self.note("hidden", "Private")
        self.assertEqual(app.post(PATH, prior), empty)
        self.api.call("PATCH", "records/" + first["id"], {"patch": purchase(900, self.person),
                                                          "expected": first["updatedAt"]})
        self.api.call("PATCH", "records/" + second["id"], {"expected": second["updatedAt"], "deleted": True})
        result = app.post(PATH, prior)
        [changed] = result["items"]
        old = {item["spendingMinor"]: item["key"] for item in initial["items"]}
        self.assertEqual(changed["key"], old[500])
        self.assertEqual(changed["spendingMinor"], 900)
        self.assertEqual(result["removed"], [old[700]])
        self.assertEqual(result["snapshot"], app.get("projections")["snapshot"])
        for secret in (self.zone, self.person, first["id"], "hidden", "generation", "Private"):
            self.assertNotIn(secret, json.dumps(result))

    def test_selected_visits_track_target_changes_and_withdrawal(self):
        app, grant = self.authorize("places.visits.v1")
        place = self.api.create("tupa.place", {"name": "Pier", "address": "Private"})
        value = {"participantId": self.person, "placeId": place["id"], "day": "2026-12-20", "selected": True}
        visit = self.api.create("tupa.visit", {"visit": value})
        base = {"scope": grant["scope"]}
        first = app.post(PATH, base)
        known = {**base, "known": metadata(first)}
        self.api.call("PATCH", "records/" + place["id"], {"patch": {"address": "Hidden"}})
        self.assertEqual(app.post(PATH, known), {**first, "items": []})
        self.api.call("PATCH", "records/" + place["id"], {"patch": {"name": "Harbour"}})
        renamed = app.post(PATH, known)
        [item] = renamed["items"]
        self.assertEqual(item["place"], "Harbour")
        self.assertEqual(item["key"], first["items"][0]["key"])
        self.assertNotEqual(item["revision"], first["items"][0]["revision"])
        self.api.call("PATCH", "records/" + visit["id"], {"expected": visit["updatedAt"],
                                                           "patch": {"visit": {**value, "selected": False}}})
        current = app.post(PATH, {**base, "known": metadata(renamed)})
        self.assertEqual(current["items"], [])
        self.assertEqual(current["removed"], [item["key"]])

    def test_highlight_pages_and_stale_cursor(self):
        app, grant = self.authorize("books.highlights.v1")
        book = self.api.create("tupa.book", {"title": "Voyage", "sourceMemo": "hidden"})
        for excerpt in ["One", "Two", "Three"]:
            self.api.create("tupa.highlight", {"highlight": {"participantId": self.person,
                             "bookId": book["id"], "selected": True, "excerpt": excerpt}})
        base = {"scope": grant["scope"]}
        full = app.get("projections")
        known = metadata(full)
        first = app.post(PATH, {**base, "known": known[:1], "more": True})
        self.assertEqual(first["next"], known[0]["key"])
        self.assertEqual(first["items"], [])
        cursor = {**base, "after": first["next"], "snapshot": first["snapshot"]}
        second = app.post(PATH, {**cursor, "limit": 1})
        self.assertEqual(second["next"], known[1]["key"])
        self.assertEqual(metadata(second), known[1:2])
        self.api.call("PATCH", "records/" + book["id"], {"patch": {"title": "Journey"}})
        app.post(PATH, cursor, 409)
        changed = app.post(PATH, {**base, "since": full["snapshot"], "known": known})
        self.assertEqual([item["book"] for item in changed["items"]], ["Journey"] * 3)
        self.assertNotIn("hidden", json.dumps(changed))
        for malformed in [{"known": list(reversed(known))}, {"known": known[:1] * 2},
                          {"known": known[:1] * 101}, {"known": full["items"]}, {"more": True},
                          {"after": known[0]["key"]}, {"limit": 101}, {"zone": self.zone}]:
            app.post(PATH, {**base, **malformed}, 400)

    def test_delta_requires_the_live_grant_and_matching_scope(self):
        app, grant = self.authorize("books.highlights.v1")
        places, other = self.authorize("places.visits.v1")
        body = {"scope": grant["scope"]}
        self.public.post(PATH, body, 401)
        self.owner.post(PATH, body, 401)
        places.post(PATH, body, 403)
        app.post(PATH, {"scope": other["scope"]}, 403)
        app.in_zone(self.zone).post(PATH, body, 403)
        app.post(PATH + "?zoneId=bad", body, 400)
        page = app.post(PATH, body)
        self.owner.delete("me/projection-grants/" + grant["id"])
        app.post(PATH, {**body, "since": page["snapshot"]}, 401)
        self.assertEqual(places.post(PATH, {"scope": other["scope"]})["items"], [])
