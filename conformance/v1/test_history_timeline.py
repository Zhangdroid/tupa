"""Portable history facts preserve raw field evidence and the meaning of each clock."""

import json
from urllib.parse import urlencode

from wire import Case

PATH = "timeline/history"


class History(Case):
    def timeline(self, **query):
        return self.api.get(PATH + "?" + urlencode(query))

    def test_occurrence_does_not_infer_attendance_from_booking_or_prose(self):
        explicit = "2025-10-01T00:15:00.123999+09:00"
        reported = self.api.create("tupa.note", {"title": "Morning", "content": "privateMarker",
                                   "occurredAt": explicit}, source="journal-1")
        booked = self.api.create("tupa.event", {"title": "Tentative", "start": "2025-10-01T00:00:00Z",
                                 "notes": "privateMarker"})
        due = self.api.create("tupa.reminder", {"title": "Reminder", "due": "2025-09-01T11:00:00Z"})
        undated = self.note(content="Booked for 2025-10-01, privateMarker")
        result = self.timeline(axis="occurred")
        self.assertNotIn("privateMarker", json.dumps(result))
        self.assertEqual([item["source"]["recordId"] for item in result["items"]],
                         [booked["id"], reported["id"], due["id"]])
        self.assertEqual([item["evidence"][1]["role"] for item in result["items"]],
                         ["scheduled", "reported", "due"])
        event = result["items"][1]
        self.assertEqual(event["occurredAt"], "2025-09-30T15:15:00.123Z")
        self.assertEqual(event["recordedAt"], reported["createdAt"])
        self.assertEqual(event["evidence"], [
            {"anchor": "createdAt", "role": "recorded", "value": reported["createdAt"]},
            {"anchor": "payload.occurredAt", "role": "reported", "value": explicit},
        ])
        self.assertEqual(event["source"]["zoneId"], self.zone)
        self.assertEqual(event["source"]["source"], "journal-1")
        history = self.api.get("records/" + reported["id"] + "/history")["items"][0]
        self.assertEqual(history["seq"], event["source"]["seq"])
        self.assertEqual(self.timeline(axis="occurred", source="journal-1")["items"], [event])
        window = {"from": "2025-09-30T15:15:00.123Z", "to": "2025-10-01T00:00:00Z"}
        self.assertEqual(self.timeline(axis="occurred", **window)["items"], [event])
        entries = {row["source"]["recordId"]: row for row in self.timeline()["items"]}
        self.assertNotIn("occurredAt", entries[undated["id"]])
        self.assertEqual(entries[undated["id"]]["recordedAt"], undated["createdAt"])
        self.api.call("PATCH", "records/" + reported["id"], {"patch": {"title": "Corrected"}})
        revised = self.timeline(source="journal-1")["items"][0]
        self.assertNotEqual(revised["source"]["revision"], event["source"]["revision"])
        self.assertEqual(revised["recordedAt"], event["recordedAt"])
        self.api.delete("records/" + reported["id"], 200)
        self.assertEqual(self.timeline(source="journal-1")["items"], [])

    def test_calendar_days_preserve_precision(self):
        person = self.api.create("tupa.participant", {"name": "A"})
        place = self.api.create("tupa.place", {"name": "B"})
        self.api.create("tupa.visit", {"visit": {"participantId": person["id"],
                        "placeId": place["id"], "day": "2026-05-01"}})
        self.api.create("tupa.trip", {"title": "Plans", "tripV1": {"startDay": "2026-05-02"}})
        self.api.create("example.activity", {"date": "2026-04-30", "private": "secret"})
        self.assertEqual(self.timeline(axis="occurred")["items"], [])
        result = self.timeline(axis="day", **{"from": "2026-05-01", "to": "2026-05-03"})
        planned, visited = result["items"]
        self.assertEqual(planned["evidence"][1]["role"], "plannedDay")
        self.assertNotIn("occurredAt", visited)
        self.assertEqual(visited["evidence"][1],
                         {"anchor": "payload.visit.day", "role": "calendar", "value": "2026-05-01"})
        self.assertEqual(self.timeline(axis="day", type="example.activity")["items"][0]["day"],
                         "2026-04-30")

    def test_cursor_ties_snapshot_and_scope(self):
        ids = [self.api.create("tupa.note", {"title": str(i), "content": "hidden",
               "occurredAt": "2026-01-01T00:00:00Z"})["id"] for i in range(4)]
        page = self.timeline(axis="occurred", limit=1)
        first = page["next"]
        observed = []
        while True:
            observed.extend(item["source"]["recordId"] for item in page["items"])
            if "next" not in page:
                break
            page = self.timeline(axis="occurred", limit=1, after=page["next"])
        self.assertEqual(observed, sorted(ids))
        self.api.get(PATH + "?axis=recorded&after=" + first, 409)
        self.note()
        self.api.get(PATH + "?axis=occurred&after=" + first, 409)
        for query in ("axis=other", "axis=day&from=2025-01-01T00:00:00Z", "from=2025-01-01",
                      "limit=51", "scope=all", "axis=day&axis=occurred"):
            self.api.get(PATH + "?" + query, 400)
        token = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": "read"}, 201)
        self.public.as_token(token["token"]).get(PATH, 403)
        self.public.get(PATH, 401)
        self.other.in_zone(self.zone).get(PATH, 404)
        self.assertTrue(set(ids).isdisjoint(entry["source"]["recordId"]
                                            for entry in self.owner.get(PATH)["items"]))
