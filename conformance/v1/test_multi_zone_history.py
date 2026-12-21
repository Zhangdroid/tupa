"""Explicit owner-selected history with stable cross-zone ties and source identity."""

from wire import Case

PATH = "timeline/history"


class CombinedHistory(Case):
    def setUp(self):
        super().setUp()
        self.second = self.owner.post("zones", {"name": "B " + self.id()}, 201)["id"]
        self.zones = [self.second, self.zone]
        self.other_zone = self.owner.in_zone(self.second)

    def test_colliding_keys_and_mixed_precision(self):
        # The same import can produce identical IDs and source strings in two different zones.
        for api, title, when in ((self.api, "A", "2026-05-01T12:00:00.0009+02:00"),
                                 (self.other_zone, "B", "2026-05-01T10:00:00Z")):
            api.create("tupa.note", {"title": title, "content": "secret",
                       "occurredAt": when}, id=self.personal, source="journal")
            api.create("tupa.event", {"title": title + " planned",
                       "start": when}, id=self.zone)
        early = self.api.create("tupa.note", {"title": "Earlier", "content": "",
                                "occurredAt": "2026-05-01T09:00:00Z"})
        query = {"zoneIds": self.zones, "axis": "occurred", "limit": 1}
        rows = []
        while True:
            page = self.owner.post(PATH, query)
            self.assertEqual(page["zoneIds"], sorted(self.zones))
            self.assertEqual(page["axis"], "occurred")
            self.assertEqual(page["version"], 1)
            self.assertEqual(len(page["items"]), 1)
            rows.extend(page["items"])
            if "next" not in page:
                break
            self.assertLess(len(rows), 5)
            query.update(after=page["next"], zoneIds=query["zoneIds"][::-1])
        self.assertEqual([(row["source"]["zoneId"], row["source"]["recordId"]) for row in rows],
                         [(z, i) for z in sorted(self.zones)
                          for i in sorted([self.personal, self.zone])] + [(self.zone, early["id"])])
        self.assertNotIn("secret", str(rows))
        for row in rows:
            source = row["source"]
            history = self.owner.in_zone(source["zoneId"]).get(
                "records/" + source["recordId"] + "/history")["items"][0]
            self.assertEqual(row["label"], history["record"]["payload"]["title"])
            self.assertEqual(source["seq"], history["seq"])
            expected = "scheduled" if source["type"] == "tupa.event" else "reported"
            self.assertEqual(row["evidence"][1]["role"], expected)
        filtered = self.owner.post(PATH, {"zoneIds": self.zones, "axis": "occurred",
                                   "from": "2026-05-01T10:00:00Z", "source": "journal"})
        self.assertEqual([row["source"]["zoneId"] for row in filtered["items"]], sorted(self.zones))

    def test_cursor_scope_and_changes(self):
        self.api.create("example.fact", {"date": "2025-01-01"})
        self.other_zone.create("example.fact", {"date": "2025-01-02"})
        query = {"zoneIds": self.zones, "axis": "day", "limit": 1}
        first = self.owner.post(PATH, query)
        self.assertEqual(first["items"][0]["day"], "2025-01-02")
        continuation = {**query, "after": first["next"]}
        for changes in ({"zoneIds": [self.zone]}, {"axis": "recorded"}, {"type": "example.fact"},
                        {"from": "2025-01-01"}, {"source": "import"}):
            self.owner.post(PATH, {**continuation, **changes}, 409)
        self.owner.create("example.fact", {"date": "2025-01-03"})
        last = self.owner.post(PATH, continuation)
        self.assertNotIn("next", last)
        self.assertEqual(last["items"][0]["day"], "2025-01-01")
        self.other_zone.create("example.fact", {"date": "2025-01-04"})
        self.owner.post(PATH, continuation, 409)

    def test_no_implicit_scope(self):
        record = self.note()
        query = {"zoneIds": self.zones}
        for bad in ({}, {"zoneIds": []}, {"zoneIds": [self.zone] * 2},
                    {**query, "limit": 51}, {**query, "scope": "all"}):
            self.owner.post(PATH, bad, 400)
        self.owner.post(PATH + "?scope=all", query, 400)
        self.owner.post(PATH, {"zoneIds": [self.zone, record["id"]]}, 404)
        other = self.other.post("zones", {"name": self.id()}, 201)["id"]
        self.owner.post(PATH, {"zoneIds": [self.zone, other]}, 404)
        self.other.post(PATH, query, 404)
        self.public.post(PATH, query, 401)
        for scope in ("read", "write"):
            token = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": scope}, 201)
            self.public.as_token(token["token"]).post(PATH, query, 403)
        self.assertEqual(self.api.post(PATH, {"zoneIds": [self.second]})["items"], [])
        self.assertEqual(self.owner.post(PATH, query)["items"], self.api.get(PATH)["items"])
