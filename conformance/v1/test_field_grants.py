"""Field grants expose one catalogued fact per record, including future records."""

import json
from wire import Case


GRANTS = "me/app-grants"
PREVIEW = GRANTS + "/preview"
CATALOG = GRANTS + "/policies"
EVIDENCE = "memory/evidence"
PLACE = {"kind": "place.name", "recordTypes": ["tupa.place"]}
BOOK = {"kind": "book.title", "recordTypes": ["tupa.book"]}
TASK = {"kind": "task.done", "recordTypes": ["tupa.task"]}


class FieldGrants(Case):
    def setUp(self):
        # A separate issuer keeps these independent of fixed-selection rate limits.
        self.issuer = self.other
        self.zone = self.issuer.post("zones", {"name": self.id()}, 201)["id"]
        self.api = self.issuer.in_zone(self.zone)

    def preview(self, policy, **options):
        return self.issuer.post(PREVIEW, {"zoneId": self.zone, "policy": policy, **options})

    def issue(self, **options):
        grant = self.issuer.post(GRANTS, {"appId": "example.library", "zoneId": self.zone,
                                         **options}, 201)
        return self.public.as_token(grant["token"])

    def check_item(self, item, record, kind, anchor, value):
        ref = item["ref"]
        self.assertEqual(item, {"value": value, "ref": {
            "version": 1, "zoneId": self.zone, "recordId": record["id"],
            "kind": kind, "anchor": anchor, "method": "field",
            "revision": ref["revision"], "digest": ref["digest"],
        }})
        self.assertRegex(ref["digest"], r"^[a-f0-9]{64}$")

    def test_catalog_preview_and_rejections(self):
        catalog = self.issuer.get(CATALOG)
        self.assertEqual(catalog["version"], 1)
        for policy, anchor, fmt in [
            (PLACE, "payload.name", "text"), (BOOK, "payload.title", "text"),
            (TASK, "payload.done", "boolean"),
            ({"kind": "event.time", "recordTypes": ["tupa.booking", "tupa.event", "tupa.reminder"]},
             "event.start", "utc"),
        ]:
            self.assertIn({**policy, "anchor": anchor, "format": fmt}, catalog["items"])
        before = self.issuer.get(GRANTS)
        preview = {"zoneId": self.zone, "policy": PLACE}
        self.assertEqual(self.issuer.post(PREVIEW, preview), {"version": 1, "items": []})
        self.assertEqual(self.issuer.get(GRANTS), before)
        self.owner.post(PREVIEW, preview, 404)
        pat = self.public.as_token(self.issuer.post("me/tokens", {}, 201)["token"])
        pat.get(CATALOG, 403)
        pat.post(PREVIEW, preview, 403)
        for invalid in ({"anchor": "payload.address"}, {"path": "$.payload.name"},
                        {"recordTypes": ["tupa.person"]}, {"recordTypes": ["tupa.place", "tupa.book"]},
                        {"kind": "payload.name"}, {"kind": "place.address"}):
            data = {**preview, "policy": {**PLACE, **invalid}}
            self.issuer.post(PREVIEW, data, 400)
            self.issuer.post(GRANTS, {**data, "appId": "example.maps"}, 400)
        for invalid in ({"after": "bad"}, {"limit": 21}, {"limit": 0}, {"allowMcp": True}):
            self.issuer.post(PREVIEW, {**preview, **invalid}, 400)

    def test_place_preview_fixed_and_ongoing(self):
        place = self.api.create("tupa.place", {"name": "Seaside", "address": "Private",
            "location": {"lat": 47.25, "lng": -122.12}, "description": "Unpublished"})
        self.api.create("tupa.person", {"name": "Private person"})
        self.issuer.create("tupa.place", {"name": "Other zone"})
        page = self.preview(PLACE)
        self.assertEqual(len(page["items"]), 1)
        self.check_item(page["items"][0], place, "place.name", "payload.name", "Seaside")
        ref = page["items"][0]["ref"]
        for change in ({"anchor": "payload.address"}, {"method": "text"}, {"digest": "0" * 64}):
            self.issuer.post(GRANTS, {"zoneId": self.zone, "appId": "example.maps",
                                      "sources": [{**ref, **change}]}, 409)
        fixed = self.issue(sources=[ref])
        live = self.issue(policy=PLACE)
        self.assertEqual(fixed.get(EVIDENCE), page)
        self.assertEqual(live.get(EVIDENCE), page)
        live.get(CATALOG, 403)
        live.post(PREVIEW, {"zoneId": self.zone, "policy": BOOK}, 403)
        live.get(EVIDENCE + "?path=payload.address", 400)
        live.rpc(status=403)
        path = "records/" + place["id"]
        live.get(path, 403)
        self.api.call("PATCH", path, {"patch": {"name": "Old Town"}})
        self.assertEqual(fixed.get(EVIDENCE)["items"], [])
        item = live.get(EVIDENCE)["items"][0]
        self.check_item(item, place, "place.name", "payload.name", "Old Town")
        self.assertNotEqual(item["ref"]["revision"], ref["revision"])
        self.api.delete(path, 200)
        self.assertEqual(live.get(EVIDENCE)["items"], [])

    def test_task_flags_omit_missing_and_page_consistently(self):
        reader = self.issue(policy=TASK, allowMcp=True)
        self.api.create("tupa.task", {"title": "Private missing"})
        self.api.create("tupa.note", {"title": "Private", "content": "Hidden", "done": True})
        tasks = [self.api.create("tupa.task", {"title": "Private", "done": done})
                 for done in (True, False)]
        tasks.sort(key=lambda row: row["id"])
        for index, task in enumerate(tasks):
            args = {"limit": 1}
            query = "?limit=1"
            if index:
                args["after"] = tasks[0]["id"]
                query += "&after=" + args["after"]
            page = self.preview(TASK, **args)
            self.assertEqual(len(page["items"]), 1)
            self.check_item(page["items"][0], task, "task.done", "payload.done",
                            "true" if task["payload"]["done"] else "false")
            self.assertEqual(page.get("next"), tasks[0]["id"] if not index else None)
            self.assertEqual(reader.get(EVIDENCE + query), page)
            rpc = reader.rpc("list_evidence", args)
            self.assertNotIn("Private", json.dumps(rpc))
            self.assertEqual(json.loads(rpc["result"]["content"][0]["text"]), page)
        self.assertEqual([t["name"] for t in reader.rpc()["result"]["tools"]], ["list_evidence"])

    def test_bulk_revocation_is_scoped_and_idempotent(self):
        book = self.api.create("tupa.book", {"title": "Atlas", "author": "Private"})
        self.api.create("tupa.note", {"title": "Hidden", "content": "Private"})
        page = self.preview(BOOK)
        self.assertEqual(len(page["items"]), 1)
        self.check_item(page["items"][0], book, "book.title", "payload.title", "Atlas")
        reader = self.issue(policy=BOOK, allowMcp=True)
        fixed = self.issue(sources=[page["items"][0]["ref"]])
        other_app = self.issue(policy=BOOK, appId="example.library.extra")
        other_zone = self.issuer.post("zones", {"name": "Other library"}, 201)["id"]
        elsewhere = self.issue(policy=BOOK, zoneId=other_zone)
        participant = self.api.create("tupa.participant", {"name": "Viewer"})
        binding = self.issuer.post("me/bindings", {"zoneId": self.zone,
                                  "participantId": participant["id"]}, 201)
        purpose = "places.visits.v1"
        self.issuer.post("me/projection-policy", {"zoneId": self.zone, "purpose": purpose,
                                                 "enabled": True}, 204)
        projection = self.issuer.post("me/projection-grants", {
            "appId": "example.library", "bindingId": binding["id"], "purpose": purpose,
        }, 201)
        revoke = GRANTS + "?appId=example.library&zoneId=" + self.zone
        for bad in (GRANTS, GRANTS + "?appId=example.library", GRANTS + "?zoneId=" + self.zone,
                    revoke + "&appId=example.library.extra", revoke + "&scope=all"):
            self.issuer.delete(bad, 400)
        self.owner.delete(revoke, 404)
        reader.delete(revoke, 403)
        self.assertEqual(reader.get(EVIDENCE), page)
        self.issuer.delete(revoke)
        self.issuer.delete(revoke)
        fixed.get(EVIDENCE, 401)
        reader.get(EVIDENCE, 401)
        reader.rpc("list_evidence", status=401)
        self.assertEqual(other_app.get(EVIDENCE), page)
        self.assertEqual(elsewhere.get(EVIDENCE)["items"], [])
        self.public.as_token(projection["token"]).get("projections")
