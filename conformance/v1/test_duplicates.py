"""Human-reviewed entity duplicates over public HTTP only."""

import json

from wire import Case


def route(record):
    return "entities/" + record["id"] + "/duplicates"


def confirm(candidate):
    return {"otherId": candidate["otherId"], "revision": candidate["revision"],
            "otherRevision": candidate["otherRevision"], "confirm": True}


class DuplicateReview(Case):
    def pair(self):
        first = self.api.create("tupa.person", {"name": "Ana", "entityV1": {"aliases": ["A. Liu"]}})
        second = self.api.create("tupa.person", {"name": "Ａ.  ＬＩＵ"})
        page = self.api.get(route(first))
        self.assertEqual(len(page["items"]), 1)
        return first, second, page["items"][0]

    def test_exact_name_and_alias_hints_are_private_and_paginated(self):
        for kind in ("person", "organization", "place", "event"):
            record_type = "tupa." + kind

            def create(label, aliases):
                base = ({"title": label, "start": "2026-01-01T00:00:00Z"}
                        if kind == "event" else {"name": label})
                return self.api.create(record_type, {**base, "entityV1": {"aliases": aliases},
                                                     "private": "private-marker"})

            first = create("ＤＥＭＯ   Café", ["翠湖"])
            name = create("demo\tCAFE\u0301", ["翠湖"])
            alias = create("Different", [" 翠湖 "])
            create("Demo Cafe", [])
            create("Demo", [])
            removed = create("翠湖", [])
            self.api.delete("records/" + removed["id"], 200)
            page_path = route(first) + "?limit=1"
            page = self.api.get(page_path)
            matches = {}
            cursors = set()
            while True:
                for item in page["items"]:
                    self.assertEqual(set(item), {"id", "otherId", "type", "revision",
                                                 "otherRevision", "basis"})
                    self.assertEqual(item["type"], record_type)
                    self.assertEqual(item["id"], first["id"])
                    self.assertNotIn(item["otherId"], matches)
                    matches[item["otherId"]] = item["basis"]
                if "next" not in page:
                    break
                self.assertNotIn(page["next"], cursors)
                cursors.add(page["next"])
                page = self.api.get(page_path + "&after=" + page["next"])
            self.assertEqual(matches, {name["id"]: "name", alias["id"]: "alias"})
        self.api.get(route(first) + "?limit=0", 400)
        self.api.get(route(first) + "?after=invalid", 400)
        self.assertEqual(self.api.get("records?type=tupa.relation")["items"], [])

    def test_explicit_symmetric_confirmation_undo_and_history(self):
        a, b, hint = self.pair()
        reverse = self.api.get(route(b))["items"][0]
        request = confirm(hint)
        self.api.post(route(a), {**request, "confirm": False}, 400)
        self.api.post(route(a), {**request, "origin": "ai"}, 400)
        self.api.post(route(a), {k: v for k, v in request.items() if k != "confirm"}, 400)
        self.assertEqual(self.api.get("records/" + a["id"] + "/related")["items"], [])
        edge = self.api.post(route(a), request)
        self.assertEqual(self.api.post(route(b), confirm(reverse)), edge)
        self.assertEqual(edge["type"], "tupa.relation")
        first, last = sorted([a, b], key=lambda record: record["id"])
        rev = {a["id"]: hint["revision"], b["id"]: hint["otherRevision"]}
        self.assertEqual(edge["payload"], {
            "kind": "tupa.entity.v1.duplicate", "origin": "manual", "evidence": "alias",
            "from": first["id"], "to": last["id"],
            "fromRevision": rev[first["id"]], "toRevision": rev[last["id"]],
            "fromClock": first["updatedAt"], "toClock": last["updatedAt"],
        })
        for value in ("Ana", "A. Liu", "ＬＩＵ"):
            self.assertNotIn(value, json.dumps(edge, ensure_ascii=False))
        for subject, other in [(a, b), (b, a)]:
            self.assertEqual(self.api.get(route(subject))["items"], [])
            self.assertEqual(self.api.get("records/" + subject["id"] + "/related")["items"],
                             [{"relation": edge, "record": other}])
        undo = route(b) + "/" + a["id"]
        tombstone = self.api.delete(undo, 200)
        self.assertTrue(tombstone["deleted"])
        self.assertEqual(tombstone["id"], edge["id"])
        self.assertEqual(self.api.delete(undo, 200), tombstone)
        self.assertEqual(self.api.get(route(a))["items"], [hint])
        self.assertEqual(self.api.get("records/" + a["id"] + "/related")["items"], [])
        for record in [a, b]:
            self.assertEqual(self.api.get("records/" + record["id"]), record)
        history = self.api.get("records/" + edge["id"] + "/history")["items"]
        self.assertEqual([item["record"] for item in history], [tombstone, edge])
        renewed = self.api.post(route(a), request)
        self.assertEqual(renewed["id"], edge["id"])
        self.assertFalse(renewed["deleted"])

    def test_stale_wrong_type_deleted_and_foreign_endpoints_are_rejected(self):
        a, b, hint = self.pair()
        other_type = self.api.create("tupa.organization", {"name": "Ana"})
        self.api.get(route(self.note()), 422)
        request = confirm(hint)
        for invalid in [a, other_type]:
            self.api.post(route(a), {**request, "otherId": invalid["id"]}, 422)
        third = self.api.create("tupa.person", {"name": "Bo"})
        self.api.create("tupa.person", {"name": "BO"})
        unrelated = self.api.get(route(third))["items"][0]
        self.api.post(route(a), {**request, "otherId": third["id"],
                                 "otherRevision": unrelated["revision"]}, 422)
        for outside in [self.owner, self.other]:
            foreign = outside.create("tupa.person", {"name": "Ana"})
            outside.get(route(a), 404)
            self.api.post(route(a), {**request, "otherId": foreign["id"]}, 404)
        self.other.in_zone(self.zone).get(route(a), 404)
        self.assertEqual(self.api.get(route(a))["items"], [hint])
        path = "records/" + b["id"]
        self.api.call("PATCH", path, {"patch": {"name": "A. Liu"}})
        self.api.post(route(a), request, 409)
        self.api.delete(path, 200)
        self.api.post(route(a), request, 404)
        self.api.get(route(b), 404)
        self.assertEqual(self.api.get("records?type=tupa.relation")["items"], [])

    def test_generic_writes_and_scoped_tokens_cannot_impersonate_review(self):
        a, b, hint = self.pair()
        self.public.get(route(a), 401)
        issued = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": "write"}, 201)
        writer = self.public.as_token(issued["token"])
        writer.get(route(a), 403)
        writer.post(route(a), confirm(hint), 403)
        edge = self.api.post(route(a), confirm(hint))
        path = "records/" + edge["id"]
        writer.delete(route(a) + "/" + b["id"], 403)
        self.api.create("tupa.relation", edge["payload"], 403)
        self.api.call("PATCH", path, {"patch": {"kind": "reference"}}, 403)
        self.api.delete(path, 403)
        self.api.post("sync", {"operations": [{"id": edge["id"], "deleted": True,
                                                "op": "01900000-0000-7000-8000-000000000011"}]}, 403)
        self.assertEqual(self.api.get(path), edge)

    def test_restore_review_after_endpoint_deletion(self):
        a, b, hint = self.pair()
        edge = self.api.post(route(a), confirm(hint))
        removed = self.api.delete("records/" + a["id"], 200)
        zone = self.owner.post("zones", {"name": self.id() + "-restore"}, 201)["id"]
        destination = self.owner.in_zone(zone)
        for record in (removed, b, edge):
            self.assertEqual(destination.post("restore", {"record": record}), {**record, "zoneId": zone})
        self.assertEqual(destination.get("records/" + b["id"] + "/related")["items"], [])
        self.assertTrue(destination.delete(route(b) + "/" + a["id"], 200)["deleted"])
