"""Executable examples for the portable v1 record and synchronization profile."""

import json
from pathlib import Path
from wire import Case


# Embedded here so the HTTP baseline never depends on Markdown rendering.
EXAMPLE = {
    "operations": [
        {
            "op": "01905000-0000-7000-8000-000000000011",
            "id": "01905000-0000-7000-8000-000000000001",
            "type": "example.journal",
            "schemaVersion": 1,
            "source": "journal/42",
            "clock": "1718712000000-000001-01905000-0000-7000-8000-000000000003",
            "patch": {"title": "東京 · mañana", "data": {"old": 1}},
        },
        {
            "op": "01905000-0000-7000-8000-000000000012",
            "id": "01905000-0000-7000-8000-000000000001",
            "clock": "1718712000000-000002-01905000-0000-7000-8000-000000000003",
            "patch": {"data": {"values": [1, False, None, "🌉"]}},
        },
    ]
}


class WireProfile(Case):
    def test_exact_envelope_retry_and_exclusive_page(self):
        fixture = json.loads(Path(__file__).with_name("snapshot.json").read_text(encoding="utf8"))
        first, last = self.api.post("sync", EXAMPLE)["items"]
        self.assertRegex(last["createdAt"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
        expected = {**fixture, "zoneId": self.zone, "createdAt": last["createdAt"],
                    "updatedBy": self.owner.get("me")["id"]}
        self.assertEqual(last, expected)
        self.assertIs(last["payload"]["data"]["values"][1], False)
        stamp = EXAMPLE["operations"][0]["clock"]
        self.assertEqual(first, {**expected, "payload": EXAMPLE["operations"][0]["patch"],
                                  "updatedAt": stamp, "clocks": {"p:title": stamp, "p:data": stamp}})
        self.assertEqual(self.api.post("sync", EXAMPLE), {"items": [first, last]})
        cursor = 0
        for record, more in ((first, True), (last, False)):
            page = self.api.get(f"sync?cursor={cursor}&limit=1")
            seq = page["cursor"]
            self.assertGreater(seq, cursor)
            self.assertEqual(page, {"items": [{"seq": seq, "record": record}],
                                    "zoneId": self.zone, "cursor": seq, "hasMore": more})
            cursor = seq
        self.assertEqual(self.api.get(f"sync?cursor={cursor}"),
                         {"items": [], "zoneId": self.zone, "cursor": cursor, "hasMore": False})
        other = self.owner.post("zones", {"name": "Second protocol example"}, 201)["id"]
        receipt = self.owner.in_zone(other).post("sync", EXAMPLE)["items"][-1]
        self.assertEqual(receipt, {**expected, "zoneId": other, "createdAt": receipt["createdAt"]})

    def test_device_order_equal_clock_and_unset(self):
        initial = self.api.post("sync", EXAMPLE)["items"][-1]
        stamp = initial["updatedAt"][:-1] + "4"

        def edit(number, **kwargs):
            return {"id": initial["id"], "op": f"01905000-0000-7000-8000-{number:012x}",
                    "clock": stamp, **kwargs}

        operations = [
            edit(31, patch={"data": ["winner"], "annotation": None}, unset=["title"]),
            edit(32, patch={"data": ["equal"], "title": "equal"}),
            {**edit(33, patch={"data": ["older"], "title": "older", "late": True}),
             "clock": initial["updatedAt"]},
        ]
        items = self.api.post("sync", {"operations": operations})["items"]
        self.assertEqual(items[0], items[1])
        self.assertEqual(items[0]["payload"], {"data": ["winner"], "annotation": None})
        self.assertEqual(items[2]["payload"], {**items[0]["payload"], "late": True})
        self.assertEqual(items[2]["updatedAt"], stamp)
        self.assertEqual(items[2]["clocks"], {
            "p:title": stamp, "p:data": stamp, "p:annotation": stamp,
            "p:late": initial["updatedAt"]})
        for invalid in (edit(34, patch={"a": 1}, unset=["a"]),
                        edit(35, patch={"a": 1}, schemaVersion=2),
                        edit(36, zoneId=self.zone)):
            self.assertEqual(self.api.post("sync", {"operations": [invalid]}, 400),
                             {"error": "invalid_request", "failedIndex": 0})
        self.assertEqual(self.api.get("records/" + initial["id"]), items[2])
