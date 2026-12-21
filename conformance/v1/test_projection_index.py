"""Incremental and full projection reads must agree across changes and grant rotation."""

from wire import Case


class ProjectionIndex(Case):
    def test_linked_label_fanout_removal_and_grant_rotation(self):
        subject = self.api.create("tupa.participant", {"name": "Owner"})
        binding = self.owner.post("me/bindings", {"zoneId": self.zone,
                                  "participantId": subject["id"]}, 201)
        purpose = "books.highlights.v1"
        self.owner.post("me/projection-policy", {"zoneId": self.zone, "purpose": purpose,
                        "enabled": True}, 204)

        def grant(app_id):
            info = self.owner.post("me/projection-grants", {"bindingId": binding["id"],
                                   "purpose": purpose, "appId": app_id}, 201)
            return self.public.as_token(info.pop("token")), info

        reader, info = grant("example.reader")
        other, other_info = grant("example.shelf")
        book = self.api.create("tupa.book", {"title": "Original"})
        for i in range(3):
            self.api.create("tupa.highlight", {"highlight": {"participantId": subject["id"],
                            "bookId": book["id"], "selected": True, "excerpt": "Line " + str(i)}})
        cached = {}

        def refresh():
            known = [{"key": key, "revision": cached[key]["revision"]} for key in sorted(cached)]
            delta = reader.post("projections/delta", {"scope": info["scope"], "known": known})
            for key in delta["removed"]:
                del cached[key]
            for entry in delta["items"]:
                cached[entry["key"]] = entry
            full = reader.get("projections")
            self.assertEqual(full["snapshot"], delta["snapshot"])
            self.assertEqual(cached, {entry["key"]: entry for entry in full["items"]})
            return delta

        self.assertEqual(len(refresh()["items"]), 3)
        original_keys = set(cached)
        other_page = other.post("projections/delta", {"scope": other_info["scope"]})
        self.assertTrue(original_keys.isdisjoint(item["key"] for item in other_page["items"]))
        path = "records/" + book["id"]
        self.api.call("PATCH", path, {"patch": {"title": "Renamed"}})
        self.assertEqual([row["book"] for row in refresh()["items"]], ["Renamed"] * 3)
        self.api.delete(path, 200)
        self.assertEqual(set(refresh()["removed"]), original_keys)
        self.api.call("PATCH", path, {"deleted": False})
        self.assertEqual(len(refresh()["items"]), 3)
        self.owner.delete("me/projection-grants/" + info["id"])
        reader.post("projections/delta", {"scope": info["scope"]}, 401)
        self.assertEqual(len(other.post("projections/delta", {"scope": other_info["scope"]})["items"]), 3)
        reader, info = grant("example.reader")
        self.assertEqual(refresh()["items"], [])
