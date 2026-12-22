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

    def test_selected_fields(self):
        kind = "example.garden.harvest"
        path = "me/apps/example.garden"
        fields = {"crop": {"type": "text"}, "count": {"type": "integer"},
                  "contact": {"type": "uuid"}}
        spec = {"fields": fields, "projects": ["crop", "count"]}
        manifest = {"version": 2, "appId": "example.garden", "types": {kind: spec}}
        purpose = "app.selected.v1:example.garden.harvest:count=integer,crop=text"
        policy = {"zoneId": self.zone, "purpose": purpose, "enabled": True}
        self.owner.post("me/projection-policy", policy, 422)
        for invalid in ("contact", "unknown", "personalSelectionV1", "crop.private"):
            invalid_spec = {**spec, "projects": [invalid]}
            self.owner.call("PUT", path, {**manifest, "types": {kind: invalid_spec}}, 400)
        self.owner.call("PUT", path, manifest)
        mine = self.api.create("tupa.participant", {"name": "Private"})["id"]
        peer = self.api.create("tupa.participant", {"name": "Peer"})["id"]
        binding = self.owner.post("me/bindings", {"zoneId": self.zone, "participantId": mine}, 201)
        for invalid in ("app.selected.v1:tupa.purchase:total=number", purpose + ",crop=text",
                        purpose.replace("example.garden", "tupa.finance")):
            self.owner.post("me/projection-policy", {**policy, "purpose": invalid}, 400)
        self.owner.post("me/projection-policy", {**policy, "purpose": purpose + ",private=text"}, 422)
        self.owner.post("me/projection-policy", policy, 204)
        request = {"bindingId": binding["id"], "appId": "example.cook", "purpose": purpose}
        grant = self.owner.post("me/projection-grants", request, 201)
        reader = self.public.as_token(grant["token"])
        selected = {"participantId": mine, "selected": True, "purpose": purpose}
        data = {"crop": "Peas", "count": 3, "private": "Home address", "contact": peer}
        for override in ({"participantId": peer}, {"selected": False}, {"purpose": purpose + ",private=text"},
                         {"extra": True}, {"selected": 1}):
            self.api.create(kind, {**data, "personalSelectionV1": {**selected, **override}})
        self.api.create(kind, data)
        self.api.create(kind, {"crop": "Missing count", "personalSelectionV1": selected})
        record = self.api.create(kind, {**data, "personalSelectionV1": selected})
        url = "records/" + record["id"]
        page = reader.get("projections")
        [first] = page["items"]
        header = {"key": first["key"], "revision": first["revision"]}
        self.assertEqual(first, {**header, "values": {"count": 3, "crop": "Peas"}})
        query = {"scope": grant["scope"]}
        self.assertEqual(reader.post("projections/delta", query), {**page, "removed": []})

        def change(patch):
            nonlocal record
            record = self.api.call("PATCH", url, {"expected": record["updatedAt"], "patch": patch})

        stale = record["updatedAt"]
        change({"private": "Changed"})
        self.assertEqual(reader.get("projections"), page)
        change({"count": 7})
        query["known"] = [header]
        [updated] = reader.post("projections/delta", query)["items"]
        self.assertEqual(updated["key"], first["key"])
        self.assertNotEqual(updated["revision"], first["revision"])
        self.assertEqual(updated["values"]["count"], 7)
        change({"personalSelectionV1": {**selected, "selected": False}})
        self.api.call("PATCH", url, {"expected": stale, "patch": {"personalSelectionV1": selected}}, 409)
        self.assertEqual(reader.post("projections/delta", query)["removed"], [first["key"]])
        change({"personalSelectionV1": selected})
        self.assertEqual(reader.get("projections")["items"], [updated])
        self.api.call("PATCH", url, {"expected": record["updatedAt"], "deleted": True})
        self.assertEqual(reader.get("projections")["items"], [])
        narrower = {**spec, "projects": ["crop"]}
        self.owner.call("PUT", path, {**manifest, "types": {kind: narrower}})
        self.owner.call("PUT", path, manifest)
        reader.get("projections", 401)
        self.owner.post("me/projection-policy", policy, 204)
        replacement = self.owner.post("me/projection-grants", request, 201)
        self.owner.delete(path)
        self.public.as_token(replacement["token"]).get("projections", 401)

    def test_migration_preserves_consent(self):
        path = "me/apps/example.journal"
        kind = "example.journal.entry"
        title = {"type": "text"}
        spec = {"fields": {"title": title}, "projects": ["title"]}
        manifest = {"version": 2, "appId": "example.journal", "revision": 1, "types": {kind: spec}}
        self.owner.call("PUT", path, manifest)
        self.addCleanup(self.owner.delete, path)
        purpose = "app.selected.v1:example.journal.entry:title=text"
        policy = {"zoneId": self.zone, "purpose": purpose, "enabled": True}
        self.owner.post("me/projection-policy", policy, 204)
        member = self.api.create("tupa.participant", {"name": "Member"})
        reference = {"zoneId": self.zone, "participantId": member["id"]}
        binding = self.owner.post("me/bindings", reference, 201)
        request = {"bindingId": binding["id"], "appId": "example.tasks", "purpose": purpose}
        grant = self.owner.post("me/projection-grants", request, 201)
        reader = self.public.as_token(grant["token"])
        selection = {"participantId": member["id"], "selected": True, "purpose": purpose}
        self.api.create(kind, {"title": "Shared", "personalSelectionV1": selection})
        self.api.create(kind, {"title": "Unselected"})
        self.api.create(kind, {"personalSelectionV1": selection})
        before = reader.get("projections")
        self.assertEqual([i["values"] for i in before["items"]], [{"title": "Shared"}])

        # Filling a missing projected field would silently publish an entry.
        default = {"type": "text", "required": True, "initial": "Private"}
        rejected = {**spec, "fields": {"title": default}}
        self.owner.call("PUT", path, dict(manifest, revision=2, types={kind: rejected}), 400)
        revised = {**spec, "fields": {"title": title, "status": default}}
        self.owner.call("PUT", path, dict(manifest, revision=2, types={kind: revised}))
        backfill = {"zoneId": self.zone, "revision": 2, "confirm": True}
        self.assertEqual(self.owner.post(path + "/migrate", backfill)["changed"], 3)
        self.assertEqual(reader.get("projections"), before)
        # A stale removal cannot revoke the active grant. An approved removal does.
        removed = {"fields": revised["fields"]}
        self.owner.call("PUT", path, dict(manifest, types={kind: removed}), 409)
        self.assertEqual(reader.get("projections"), before)
        self.owner.call("PUT", path, dict(manifest, revision=3, types={kind: removed}))
        reader.get("projections", 401)
