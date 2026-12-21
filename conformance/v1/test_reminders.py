"""A single occurrence remains independently editable and stops granting times on closure."""

from wire import Case


class Reminders(Case):
    def test_snooze_and_close(self):
        due = "2027-01-01T14:00:00.000Z"
        details = {"seriesId": "01900000-0000-7000-8000-000000000010",
                   "originalDue": due, "occurrence": 0, "state": "scheduled"}
        payload = {"title": "Private reminder", "due": due, "reminderV1": details}
        for bad in [{"state": "ignored"}, {"occurrence": -1}, {"unexpected": True}]:
            self.api.create("tupa.reminder", {**payload, "reminderV1": {**details, **bad}}, 400)
        record = self.api.create("tupa.reminder", payload, source="reminder:v1:" + details["seriesId"] + ":0")
        grant = self.owner.post("me/app-grants", {
            "appId": "example.calendar", "zoneId": self.zone,
            "policy": {"kind": "event.time", "recordTypes": ["tupa.reminder"]}}, 201)
        reader = self.public.as_token(grant["token"])
        path = "records/" + record["id"]
        for state in ("scheduled", "completed", "cancelled"):
            later = "2027-01-02T15:00:00.000Z"
            self.api.call("PATCH", path, {"patch": {"due": later, "reminderV1": {**details, "state": state}}})
            self.api.settle()
            page = reader.get("memory/evidence")
            self.assertEqual([item["value"] for item in page["items"]], [later] if state == "scheduled" else [])
            self.assertNotIn("Private", str(page))
            self.assertEqual(self.api.get(path)["payload"]["reminderV1"]["originalDue"], due)
