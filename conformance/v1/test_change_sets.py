"""An assistant proposes a set of edits. It is saved as a whole, once, and undone as a whole."""

import json

from wire import Case


class ChangeSets(Case):
    def setUp(self):
        self.person = self.other
        self.tokens = []

    def tearDown(self):
        for key in self.tokens:
            self.person.delete("me/tokens/" + key)

    def agent(self, **options):
        grant = self.person.post("me/tokens", options, 201)
        self.tokens.append(grant["id"])
        return self.public.as_token(grant["token"])

    def use(self, agent, name, error=None, **args):
        result = agent.rpc(name, args)["result"]
        text = result["content"][0]["text"]
        if error:
            self.assertTrue(result["isError"])
            self.assertEqual(text, error)
            return None
        self.assertFalse(result.get("isError"), text)
        return json.loads(text)

    def test_personal_app_edits_are_absent_from_external_mcp(self):
        for scope in ("read", "write"):
            agent = self.agent(scope=scope)
            names = {tool["name"] for tool in agent.rpc()["result"]["tools"]}
            self.assertFalse(names & {"list_record_templates", "propose_app_record",
                                      "propose_app_edits"})

    def test_trip_is_proposed_saved_and_undone_as_a_whole(self):
        agent, reader = self.agent(scope="write"), self.agent(scope="read")
        names = {tool["name"] for tool in reader.rpc()["result"]["tools"]}
        self.assertLessEqual({"list_trips", "get_trip"}, names)
        self.assertFalse(names & {"propose_trip", "apply_changes", "undo_changes"})
        before = self.use(agent, "list_trips")["trips"]

        proposed = self.use(
            agent, "propose_trip", title="Harbor weekend", destinations=[{"name": "San Diego"}],
            startDay="2027-01-05", endDay="2027-01-06", timeZone="America/Los_Angeles",
            plans=[{"title": "Tide pools", "kind": "activity", "day": "2027-01-06", "time": "09:30"}],
            ideas=[{"title": "Whale watching"}])["changeSet"]
        self.assertEqual((proposed["status"], proposed["app"]), ("proposed", "trip"))
        self.assertIn("Tide pools", [item["title"] for item in proposed["items"]])
        self.assertEqual(self.use(agent, "list_trips")["trips"], before)

        # Another credential of the same person cannot save it, and neither can another account.
        second = self.agent(scope="write")
        self.use(second, "apply_changes", "change_set_not_found", id=proposed["id"])
        route = "change-sets/" + proposed["id"]
        agent.get(route, 403)
        self.owner.get(route, 404)
        self.owner.post(route + "/apply", {}, 404)

        for _ in range(2):
            saved = self.use(agent, "apply_changes", id=proposed["id"])["changeSet"]
            self.assertEqual(saved["status"], "applied")
        trips = [trip for trip in self.use(agent, "list_trips")["trips"] if trip not in before]
        self.assertEqual([trip["title"] for trip in trips], ["Harbor weekend"])
        trip = self.use(agent, "get_trip", trip=trips[0]["id"])
        plan = trip["plans"][0]
        self.assertEqual((plan["day"], plan["time"]), ("2027-01-06", "09:30"))
        # The clock of the place and the sum are given, because models get them wrong.
        self.assertEqual(trip["now"]["timeZone"], "America/Los_Angeles")
        self.assertEqual(trip["spent"], [])
        zone = self.person.in_zone(saved["zoneId"])
        event = zone.get("records/" + plan["id"])
        self.assertEqual(event["payload"]["start"], "2027-01-06T17:30:00.000Z")

        # A later edit by the person is never overwritten.
        renamed = zone.call("PATCH", "records/" + plan["id"], {"patch": {"title": "Low tide"}})
        self.assertEqual(self.person.post(route + "/undo", {}, 409)["error"], "changed_since")
        self.assertEqual(zone.get("records/" + plan["id"]), renamed)

        extra = self.use(agent, "propose_trip_changes", trip=trips[0]["id"],
                         addIdeas=[{"title": "Old Town"}])["changeSet"]
        route = "change-sets/" + extra["id"]
        self.assertEqual(self.person.post(route + "/apply", {})["changeSet"]["status"], "applied")
        self.assertEqual(self.person.post(route + "/undo", {})["changeSet"]["status"], "undone")
        ideas = self.use(agent, "get_trip", trip=trips[0]["id"])["ideas"]
        self.assertEqual([idea["title"] for idea in ideas], ["Whale watching"])
        self.assertEqual(self.person.post(route + "/apply", {}, 409)["error"], "change_set_undone")

    def test_dismissed_proposal_is_erased(self):
        agent = self.agent(scope="write")
        proposed = self.use(agent, "propose_trip", title="Never", timeZone="Asia/Tokyo",
                            destinations=[{"name": "Kyoto"}])["changeSet"]
        route = "change-sets/" + proposed["id"]
        dismissed = self.person.post(route + "/dismiss", {})["changeSet"]
        self.assertEqual((dismissed["status"], dismissed["items"]), ("dismissed", []))
        self.use(agent, "apply_changes", "change_set_dismissed", id=proposed["id"])
        self.assertEqual(self.person.get("change-sets?limit=1")["items"], [dismissed])

    def test_new_proposal_takes_the_place_of_one_that_is_not_saved(self):
        agent, second = self.agent(scope="write"), self.agent(scope="write")
        trip = {"title": "Dunes", "timeZone": "Europe/Paris", "destinations": [{"name": "Arcachon"}]}
        old = self.use(agent, "propose_trip", **trip)["changeSet"]
        self.use(second, "propose_trip", "change_set_not_found", replaces=old["id"], **trip)
        self.assertEqual(self.person.get("change-sets/" + old["id"])["changeSet"]["status"],
                         "proposed")
        new = self.use(agent, "propose_trip", replaces=old["id"], **trip)["changeSet"]
        self.assertEqual(new["status"], "proposed")
        self.use(agent, "apply_changes", "change_set_dismissed", id=old["id"])
        self.use(agent, "apply_changes", id=new["id"])
        self.use(agent, "propose_trip", "change_set_applied", replaces=new["id"], **trip)

    def test_missing_places_are_named_and_completed_before_saving(self):
        agent, second = self.agent(scope="write"), self.agent(scope="write")
        answer = self.use(
            agent, "propose_trip", title="Lanterns", timeZone="Asia/Tokyo",
            destinations=[{"name": "Kyoto", "country": "JP"}],
            plans=[{"title": "Market", "kind": "activity", "day": "2027-10-12",
                    "latitude": 35.005, "longitude": 135.7649}],
            ideas=[{"title": "Shrine", "latitude": 35.0, "longitude": -135.7}])
        proposed = answer["changeSet"]
        places = {place["title"]: place for place in answer["incomplete"]["places"]}
        self.assertEqual(set(places), {"Kyoto", "Shrine"})
        self.assertEqual(set(places["Kyoto"]["missing"]), {"latitude", "longitude"})
        self.assertTrue(places["Shrine"]["wrong"])

        kyoto = {"ref": places["Kyoto"]["ref"], "latitude": 35.0116, "longitude": 135.7681}
        shrine = {"ref": places["Shrine"]["ref"], "latitude": 34.9671, "longitude": 135.7727}
        self.use(second, "complete_proposal", "change_set_not_found",
                 id=proposed["id"], places=[kyoto])
        completed = self.use(agent, "complete_proposal", id=proposed["id"], places=[kyoto, shrine])
        self.assertNotIn("incomplete", completed)
        self.assertEqual(completed["changeSet"]["status"], "proposed")
        # What was there already stays, because the person may have read it.
        self.use(agent, "complete_proposal", id=proposed["id"],
                 places=[{**kyoto, "latitude": 34.9, "country": "US"}])
        self.use(agent, "apply_changes", id=proposed["id"])
        trip = next(trip for trip in self.use(agent, "list_trips")["trips"]
                    if trip["title"] == "Lanterns")
        saved = self.use(agent, "get_trip", trip=trip["id"])
        self.assertEqual(saved["trip"]["destinations"][0]["latitude"], 35.0116)
        self.assertEqual(saved["trip"]["destinations"][0]["country"], "JP")
        self.assertEqual(saved["ideas"][0]["longitude"], 135.7727)
        self.assertNotIn("incomplete", saved)
        self.use(agent, "complete_proposal", "change_set_applied",
                 id=proposed["id"], places=[kyoto])
