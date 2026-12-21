"""Zone-local, synthetic place definitions with no online geocoder."""

from wire import Case


# Synthetic coordinates use [longitude, latitude]. The northwest corner is
# outside the triangular boundary. The small cutout excludes an inner area.
POLYGON = {
    "type": "Polygon",
    "coordinates": [
        [[110, 10], [116, 10], [116, 16], [110, 10]],
        [[113, 11], [114, 11], [114, 12], [113, 12], [113, 11]],
    ],
}


class Regions(Case):
    def place(self, name="Example Harbour"):
        return self.api.create("tupa.place", {
            "name": name, "entityV1": {"aliases": ["三角港", "EH"]}, "regionV1": POLYGON,
        })

    def point(self, longitude, latitude):
        return self.api.create("tupa.location", {"location": {"lat": latitude, "lng": longitude}})

    def search(self, q="三角港", **filters):
        return self.api.post("memory/search", {"q": q, "inside": True, **filters})

    def test_mentions_coordinates_and_holes(self):
        region = self.place()
        inside = [self.point(115, 12), self.point(114, 13), self.point(116, 14)]
        outside = [self.point(110, 16), self.point(113.5, 11.5), self.point(112, 8)]
        note = self.note("Example Harbour")
        self.api.settle()
        expected = {item["id"] for item in inside}
        for q in ("三角港相关地点", "Example Harbour"):
            result = self.api.post("memory/search", {"q": q})
            self.assertEqual(result["region"]["state"], "resolved")
            self.assertEqual(result["region"]["id"], region["id"])
            methods = {item["recordId"]: item["methods"] for item in result["items"]}
            self.assertEqual(methods[note["id"]], ["text"])
            self.assertTrue(all(methods[key] == ["location"] for key in expected))
            self.assertFalse(set(methods) & {item["id"] for item in outside})
        found = []
        filters = {"type": "tupa.location", "limit": 1}
        for _ in range(7):
            page = self.search(**filters)
            self.assertLessEqual(len(page["items"]), 1)
            for item in page["items"]:
                self.assertEqual(item["methods"], ["location"])
                proof = item["evidence"][0]
                self.assertEqual(proof["ref"]["method"], "field")
                self.assertEqual(proof["ref"]["revision"], item["revision"])
                self.assertEqual(proof["value"], item["excerpt"])
                found.append(item["recordId"])
            if page["next"] is None:
                break
            filters["after"] = page["next"]
        self.assertIsNone(page["next"])
        self.assertEqual(found, sorted(expected))

    def test_ambiguous_and_stale_regions(self):
        place = self.place()
        point = self.point(115, 12)
        self.api.settle()
        self.assertEqual(self.search("EH")["items"], [])
        self.assertEqual(self.search("Harbour")["items"], [])
        second = self.place("Different Harbour")
        result = self.search()
        self.assertEqual(result["region"]["state"], "ambiguous")
        self.assertEqual(result["items"], [])
        self.api.delete("records/" + second["id"], 200)
        self.assertEqual(self.search()["items"][0]["recordId"], point["id"])
        self.api.call("PATCH", "records/" + point["id"], {"patch": {"location": {"lng": 120, "lat": 20}}})
        self.assertEqual(self.search()["items"], [])
        self.api.delete("records/" + place["id"], 200)
        self.assertEqual(self.search()["region"]["state"], "unresolved")

    def test_zone_isolation(self):
        self.place()
        other = self.owner.in_zone(self.owner.post("zones", {"name": "Isolated map"}, 201)["id"])
        other.create("tupa.location", {"location": {"lat": 12, "lng": 115}})
        other.settle()
        result = other.post("memory/search", {"q": "三角港", "inside": True})
        self.assertEqual(result["region"]["state"], "unresolved")
        self.assertEqual(result["items"], [])
        self.api.post("memory/search", {"q": "三角港", "scope": "all", "inside": True}, 400)
        self.api.post("memory/search", {"q": "三角港", "after": self.zone}, 400)
