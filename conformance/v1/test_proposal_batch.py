"""Explicit review of selected, independently authorized proposals."""

from concurrent.futures import ThreadPoolExecutor

from wire import Case


PROPOSALS = "me/proposals"
PREVIEW = PROPOSALS + "/preview"
REVIEW = PROPOSALS + "/review"
GRANTS = "me/proposal-grants"
SUBMIT = "ai/proposals"
APP = "example.itinerary"
START = "2027-03-05T08:00:00+09:00"
END = "2027-03-05T09:00:00+09:00"
TRIP = {"title": "Original", "start": START,
        "itineraryV1": {"kind": "stop", "timeZone": "Asia/Tokyo",
                        "notes": "Private details"}}


def request(key, patch):
    return {"requestId": key, "patch": patch}


def choose(item, action="approve"):
    return {"id": item["id"], "action": action,
            "expectedOp": item["appliedOp" if action == "undo" else "expectedOp"]}


class Batch(Case):
    def setUp(self):
        super().setUp()
        self.scope = {"appId": APP, "zoneId": self.zone}

    def suggest(self, item, patch, app=APP):
        grant = self.owner.post(GRANTS, {"appId": app, "zoneId": item["zoneId"],
                                "recordId": item["id"], "fields": list(patch)}, 201)
        agent = self.public.as_token(grant["token"])
        body = request(item["id"], patch)
        receipt = agent.post(SUBMIT, body, 201)
        self.assertEqual(receipt, agent.post(SUBMIT, body, 201))
        return receipt["id"], grant["id"], agent

    def test_selected_diffs_atomic_review_replay_and_undo(self):
        event = self.api.create("tupa.event", TRIP)
        booking = self.api.create("tupa.booking", {**TRIP, "end": END})
        task = self.api.create("tupa.task", {"title": "Todo"})
        note = self.note()
        change = {"start": "2027-03-05T13:15:00+09:00",
                  "end": "2027-03-05T16:00:00+09:00", "title": "New stop"}
        first, grant, agent = self.suggest(event, change)
        second, _, _ = self.suggest(booking, {"end": change["end"]})
        third, _, _ = self.suggest(task, {"done": False})
        skipped, _, _ = self.suggest(note, {"content": "Not selected"})
        selection = {**self.scope, "ids": [second, first, third]}
        page = self.owner.post(PREVIEW, selection)
        self.assertEqual(page["version"], 1)
        self.assertEqual([i["id"] for i in page["items"]], selection["ids"])
        before, after, todo = page["items"]
        self.assertEqual(after, self.owner.get(PROPOSALS + "/" + first))
        self.assertEqual(after["grantId"], grant)
        self.assertEqual(after["recordId"], event["id"])
        self.assertEqual(after["before"], {"title": "Original", "start": START})
        self.assertEqual(after["patch"], change)
        self.assertEqual(before["before"], {"end": END})
        self.assertEqual(todo["before"], {})
        self.assertNotIn("Private details", str(page))
        self.assertNotIn("New stop", str(self.owner.get(PROPOSALS)))
        self.assertEqual(len(self.api.get("sync")["items"]), 4)

        decision = {**self.scope, "items": [choose(after), choose(todo), choose(before, "reject")]}
        agent.post(PREVIEW, selection, 401)
        agent.post(REVIEW, decision, 401)
        self.other.post(PREVIEW, selection, 404)
        self.other.post(REVIEW, decision, 404)
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda _: self.owner.post(REVIEW, decision), range(2)))
        self.assertEqual(results[0], results[1])
        self.assertEqual(results[0], self.owner.post(REVIEW, decision))
        changes = results[0]["items"]
        self.assertEqual([item["state"] for item in changes], ["approved", "approved", "rejected"])
        self.assertNotIn("New stop", str(changes))
        self.assertEqual(self.owner.get(PROPOSALS + "/" + skipped)["state"], "pending")
        self.assertEqual(self.api.get("records/" + booking["id"]), booking)
        self.assertEqual(self.api.get("records/" + event["id"])["payload"], {**TRIP, **change})
        self.assertEqual(len(self.api.get("sync")["items"]), 6)
        self.owner.delete(GRANTS + "/" + grant)
        reverse = {**self.scope, "items": [choose(item, "undo") for item in changes[:2]]}
        undone = self.owner.post(REVIEW, reverse)
        self.assertEqual(undone, self.owner.post(REVIEW, reverse))
        self.assertEqual([item["state"] for item in undone["items"]], ["undone", "undone"])
        self.assertEqual(self.api.get("records/" + event["id"])["payload"], TRIP)
        self.assertEqual(self.api.get("records/" + task["id"])["payload"], task["payload"])
        self.owner.post(REVIEW, decision, 409)
        self.assertEqual(len(self.api.get("sync")["items"]), 8)
        actions = [r["action"] for r in self.owner.get("me/audit")["events"]
                   if r.get("device") == first]
        self.assertEqual(actions, ["proposal_undone", "proposal_approved", "proposal_submitted"])

    def test_scope_validation_and_stale_batch(self):
        a = self.note()
        b = self.api.create("tupa.booking", TRIP)
        first, _, _ = self.suggest(a, {"title": "Edit"})
        second, _, agent = self.suggest(b, {"end": END})
        other_id, _, _ = self.suggest(self.owner.create("tupa.note", a["payload"]), {"title": "B"})
        extra, _, _ = self.suggest(a, {"title": "Edit"}, "example.other")
        same = agent.post(SUBMIT, request(first, {"end": END}), 201)["id"]
        for selection, status in (([], 400), ([first, first], 400), ([second, same], 400),
                                  ([first, extra], 404), ([first, other_id], 404)):
            self.owner.post(PREVIEW, {**self.scope, "ids": selection}, status)
        self.owner.post(PREVIEW, {**self.scope, "ids": [first], "all": True}, 400)
        selected = {**self.scope, "ids": [first, second]}
        page = self.owner.post(PREVIEW, selected)
        items = [choose(row) for row in page["items"]]
        for field, status in (({"id": other_id}, 404), ({"id": extra}, 404),
                              ({"id": first}, 400), ({"expectedOp": self.zone}, 409),
                              ({"action": "create"}, 400), ({"patch": {"title": "Fake"}}, 400)):
            self.owner.post(REVIEW, {**self.scope, "items": [items[0], {**items[1], **field}]}, status)
        self.api.call("PATCH", "records/" + b["id"], {"patch": {"title": "Local edit"}})
        self.owner.post(REVIEW, {**self.scope, "items": items}, 409)
        self.assertEqual(self.api.get("records/" + a["id"]), a)
        self.assertEqual(self.owner.get(PROPOSALS + "/" + first)["state"], "pending")
        self.assertFalse(self.owner.post(PREVIEW, selected)["items"][1]["canApprove"])

    def test_travel_target_limits_and_redaction(self):
        event = self.api.create("tupa.event", {**TRIP, "end": END})
        expense = self.api.create("tupa.expense", {"amount": 10, "currency": "EUR"})
        legacy = self.api.create("tupa.booking", {"title": "Needs a schedule"})
        for target, fields, status in ((expense, ["title"], 422), (legacy, ["title"], 422),
                                       (event, ["content"], 422), (event, ["itineraryV1"], 400)):
            self.owner.post(GRANTS, {**self.scope, "recordId": target["id"], "fields": fields}, status)
        wrong = "2027-03-05T22:00:00+09:00"
        key, _, agent = self.suggest(event, {"start": wrong})
        for patch, status in (({"start": wrong, "end": START}, 400), ({"start": "tomorrow"}, 400),
                              ({"title": "X"}, 403), ({"end": END}, 403), ({"amount": 1}, 400),
                              ({"itineraryV1": TRIP["itineraryV1"]}, 400)):
            agent.post(SUBMIT, request(self.zone, patch), status)
        item = self.owner.get(PROPOSALS + "/" + key)
        self.assertFalse(item["canApprove"])
        self.owner.post(REVIEW, {**self.scope, "items": [choose(item)]}, 409)
        self.owner.post(PROPOSALS + "/" + key + "/approve", {"expectedOp": item["expectedOp"]}, 409)
        self.assertEqual(self.api.get("records/" + event["id"]), event)
        self.api.delete("records/" + event["id"], 200)
        agent.post(SUBMIT, request(self.zone, {"start": START}), 401)
        redacted = self.owner.post(PREVIEW, {**self.scope, "ids": [key]})["items"][0]
        self.assertTrue(redacted["redacted"])
        self.assertIsNone(redacted["before"])
        self.assertIsNone(redacted["patch"])
