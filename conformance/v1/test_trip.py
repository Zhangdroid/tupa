"""Trip planning through portable zone records, without an app or SDK."""

from wire import Case


class Trip(Case):
    def test_undated_and_planned_trips_keep_local_days_and_budget_units(self):
        legacy = self.api.create("tupa.trip", {"title": "Someday", "custom": True})
        details = {"destination": "Kyoto", "startDay": "2027-03-12", "endDay": "2027-03-14",
                   "timeZone": "Asia/Tokyo", "currency": "JPY", "budgetMinor": 80000}
        route = "records/" + legacy["id"]
        saved = self.api.call("PATCH", route, {"patch": {"tripV1": details}})
        self.assertEqual(saved["payload"], {**legacy["payload"], "tripV1": details})
        for change in ({"endDay": "2027-03-01"}, {"startDay": "2027-02-29"},
                       {"timeZone": "Invalid/City"}, {"currency": "yen"}, {"budgetMinor": 1.5}):
            self.api.call("PATCH", route, {"patch": {"tripV1": {**details, **change}}}, 400)
        self.api.create("tupa.trip", {"title": "No currency", "tripV1": {"budgetMinor": 0}}, 400)
        self.assertEqual(self.api.get(route), saved)
        self.assertIn("tripV1", self.api.get("schemas/tupa.trip")["payload"]["properties"])

    def test_cross_date_line_booking_and_itinerary_survive_edits_and_sync(self):
        self.api.create("tupa.booking", {"title": "Unscheduled"})
        value = {"title": "Flight", "start": "2027-03-12T17:00:00+09:00",
                 "end": "2027-03-12T11:00:00-08:00",
                 "itineraryV1": {"kind": "flight", "timeZone": "Asia/Tokyo",
                                 "endTimeZone": "America/Los_Angeles"}}
        flight = self.api.create("tupa.booking", value)
        for kind in ("tupa.booking", "tupa.event"):
            for change in ({"start": "2027-03-12T12:00:00"}, {"end": "2027-03-12T07:59:00Z"},
                           {"itineraryV1": {"kind": "stay", "timeZone": "Bad/Zone"}}):
                self.api.create(kind, {**value, **change}, 400)
        self.api.create("tupa.booking", {"title": "Missing date", "itineraryV1": value["itineraryV1"]}, 400)
        stop = self.api.create("tupa.event", {"title": "Lunch", "start": "2027-03-12T13:00:00-08:00",
                                             "itineraryV1": {"kind": "meal", "timeZone": "America/Los_Angeles"}})
        page = self.api.get("timeline?from=2027-03-12T08:00:00Z&to=2027-03-13T00:00:00Z")
        self.assertEqual(page["items"], [stop, flight])
        task = self.api.create("tupa.task", {"title": "Pack", "done": False})
        route = "records/" + task["id"]
        self.api.call("PATCH", route, {"patch": {"done": True}})
        self.assertTrue(self.api.get(route)["payload"]["done"])
        self.assertEqual(self.api.get("records/" + flight["id"])["payload"], value)

    def test_owned_trips_page_across_zones_with_account_isolation(self):
        path = "me/records?type=tupa.trip"
        zone = self.owner.post("zones", {"name": "Another holiday"}, 201)["id"]
        second = self.owner.in_zone(zone)
        record_id = "01900000-0000-7000-8000-000000000011"
        first = self.api.create("tupa.trip", {"title": "Weekend"}, id=record_id)
        other = second.create("tupa.trip", {"title": "Weekend"}, id=record_id)
        removed = self.api.create("tupa.trip", {"title": "Hidden"})
        self.api.delete("records/" + removed["id"], 200)
        self.api.create("tupa.note", {"title": "Private", "content": "S"})
        foreign = self.other.create("tupa.trip", {"title": "Another account"})
        token = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": "read"}, 201)
        self.public.as_token(token["token"]).get(path, 403)
        self.public.get(path, 401)
        for invalid in ("me/records", path + "&limit=0", path + "&after=bad",
                        path + "&type=tupa.note", path + "&zoneId=" + zone):
            self.owner.get(invalid, 400)
        seen = []
        cursors = set()
        cursor = ""
        while True:
            page = self.owner.get(path + "&limit=1" + cursor)
            self.assertLessEqual(len(page["items"]), 1)
            seen.extend(page["items"])
            if page["next"] is None:
                break
            self.assertTrue(page["items"])
            self.assertNotIn(page["next"], cursors)
            cursors.add(page["next"])
            cursor = "&after=" + page["next"]
        self.assertEqual([item for item in seen if item["id"] == record_id],
                         sorted([first, other], key=lambda item: item["zoneId"]))
        self.assertNotIn(foreign, seen)
        self.assertNotIn(removed["id"], [item["id"] for item in seen])
        self.assertTrue(all(item["type"] == "tupa.trip" and not item["deleted"] for item in seen))

    def test_retry_offline_zone_creation_is_bound_to_the_original_owner_id_and_name(self):
        pending = {"name": "Alpine weekend", "id": "01900000-0000-7000-8000-000000000031"}
        path = "zones/" + pending["id"]
        label = {"name": pending["name"]}
        self.assertEqual(self.owner.call("PUT", path, label, 201), pending)
        self.assertEqual(self.owner.call("PUT", path, label), pending)
        self.owner.call("PUT", path, {"name": "Renamed"}, 409)
        self.owner.post("zones", {"name": pending["name"]}, 409)
        self.owner.call("PUT", "zones/bad", label, 400)
        self.other.call("PUT", path, label, 409)
        self.other.in_zone(pending["id"]).get("records", 404)
        zone = self.owner.in_zone(pending["id"])
        trip = zone.create("tupa.trip", {"title": "Mountains"})
        self.assertEqual(self.owner.call("PUT", path, label), pending)
        self.assertEqual(zone.get("records")["items"], [trip])

    def test_departure_zone_is_independent_of_the_day_requested_by_search(self):
        booking = self.api.create("tupa.booking", {
            "title": "Harbour ferry", "start": "2027-03-13T00:30:00+09:00",
            "timeZone": "UTC", "itineraryV1": {"kind": "ferry", "timeZone": "Asia/Tokyo",
                                               "endTimeZone": "America/Los_Angeles"}})
        self.api.settle()
        for zone, day, local in (("Asia/Tokyo", "2027-03-13", "00:30"),
                                 ("America/Los_Angeles", "2027-03-12", "07:30")):
            result = self.api.post("memory/search", {"q": "Harbour ferry", "timeZone": zone, "day": day})
            self.assertEqual(result["timeZone"], zone)
            item = result["items"][0]
            self.assertEqual(item["recordId"], booking["id"])
            self.assertTrue(item["inDay"])
            self.assertEqual(item["event"]["timeZone"], "Asia/Tokyo")
            self.assertEqual(item["event"]["localTime"], local)
            self.assertEqual(item["event"]["start"], "2027-03-12T15:30:00.000Z")

    def test_shared_weekend_reconnect_settle_and_leave(self):
        header = self.api.create("tupa.trip", {"title": "Kyoto", "tripV1": {
            "startDay": "2027-03-13", "endDay": "2027-03-14", "timeZone": "Asia/Tokyo",
            "currency": "JPY", "budgetMinor": 18000}})
        people = [self.api.create("tupa.participant", {"name": name})["id"]
                  for name in ("Host", "Visitor", "Sam", "Kai")]
        event = self.api.create("tupa.event", {"title": "Dinner", "start": "2027-03-13T19:00:00+09:00",
                                                "itineraryV1": {"kind": "meal", "timeZone": "Asia/Tokyo"}})
        invite = self.owner.post("shares", {"zoneId": self.zone, "role": "edit", "label": "Visitor"}, 201)
        claim = self.public.post("shares/claim", {"invitation": invite["invitation"], "name": "Visitor"}, 201)
        guest = self.public.as_token(claim["accessToken"]).in_zone(self.zone)
        guest.get("sync", 403)
        contact = "shares/" + invite["id"]
        self.owner.post(contact + "/approve", {"code": claim["code"]}, 204)
        initial = guest.get("sync")
        self.assertEqual(initial["items"][0]["record"], header)
        self.assertFalse(initial["hasMore"])
        self.api.call("PATCH", "records/" + event["id"], {"patch": {"title": "Dinner upstairs"}})
        expense_id = "01900000-0000-7000-8000-000000000041"
        ops = [
            {"op": "01900000-0000-7000-8000-000000000042", "id": event["id"],
             "patch": {"start": "2027-03-13T19:30:00+09:00"}},
            {"op": "01900000-0000-7000-8000-000000000043", "id": expense_id,
             "type": "tupa.purchase", "patch": {"purchase": {
                 "title": "Dinner", "totalMinor": 12000, "day": "2027-03-13", "currency": "JPY",
                 "payer": people[0], "shares": [{"participant": member, "minor": 3000} for member in people]}}},
        ]
        batch = {"operations": ops}
        saved = guest.post("sync", batch)
        self.assertEqual(guest.post("sync", batch), saved)
        updated = self.api.get("sync?cursor=" + str(initial["cursor"]))
        self.assertEqual(len(updated["items"]), 3)
        self.assertEqual(updated["items"][-2]["record"]["payload"]["title"], "Dinner upstairs")
        self.assertEqual(updated["items"][-2]["record"]["payload"]["start"], ops[0]["patch"]["start"])
        self.assertEqual(updated["items"][-1]["record"]["updatedBy"], claim["id"])
        payment = {"repayment": {"day": "2027-03-14", "purchaseId": expense_id,
                                 "from": people[1], "to": people[0], "minor": 3000, "currency": "JPY"}}
        guest.create("tupa.repayment", payment, 403)
        self.api.create("tupa.repayment", payment)
        self.assertEqual(guest.get("records?type=tupa.repayment")["items"][0]["payload"], payment)
        guest.delete("shared")
        guest.post("sync", batch, 403)
        guest.get("records/" + expense_id, 403)
        self.assertEqual(self.api.get("records/" + expense_id), saved["items"][1])
        self.assertEqual(len(self.api.get("records?type=tupa.repayment")["items"]), 1)
