"""Review-only credentials for one existing note or task."""

import json
from concurrent.futures import ThreadPoolExecutor
from wire import Case


GRANTS = "me/proposal-grants"
REVIEW = "me/proposals"
SUBMIT = "ai/proposals"


def draft(n, **patch):
    return {"requestId": f"01905000-0000-7000-8000-{n:012x}", "patch": patch}


class Proposals(Case):
    def grant(self, record, fields):
        spec = {"zoneId": self.zone, "recordId": record["id"],
                "appId": "example.agent", "fields": fields}
        grant = self.owner.post(GRANTS, spec, 201)
        agent = self.public.as_token(grant.pop("token"))
        self.assertIn(grant, self.owner.get(GRANTS)["items"])
        self.assertEqual(grant["fields"], fields)
        return agent, grant["id"]

    def test_review_before_edit_retry_and_undo_after_revocation(self):
        note = self.api.create("tupa.note", {"title": "Private title", "content": "Original",
                                              "custom": "Unrelated"})
        route = "records/" + note["id"]
        agent, grant = self.grant(note, ["content"])
        request = draft(1, content="Suggested body")
        receipt = agent.post(SUBMIT, request, 201)
        self.assertEqual(receipt, {"id": receipt["id"], "requestId": request["requestId"]})
        self.assertEqual(agent.post(SUBMIT, request, 201), receipt)
        agent.post(SUBMIT, draft(1, content="Different body"), 409)
        self.assertEqual(self.api.get(route), note)
        self.assertNotIn("Suggested body", json.dumps(self.api.get("sync")))
        review = REVIEW + "/" + receipt["id"]
        info = self.owner.get(review)
        self.assertEqual(info["state"], "pending")
        self.assertEqual(info["before"], {"content": "Original"})
        self.assertEqual(info["patch"], request["patch"])
        self.assertTrue(info["canApprove"])
        self.assertNotRegex(json.dumps(info), "Private title|Unrelated")
        self.assertNotRegex(json.dumps(self.owner.get(REVIEW)), "Suggested body|Original|Private title")
        approval = {"expectedOp": info["expectedOp"]}
        self.owner.post(review + "/approve", {}, 400)
        self.owner.post(review + "/approve", {**approval, "patch": {"title": "Tamper"}}, 400)
        self.owner.post(review + "/approve", {"expectedOp": self.zone}, 409)
        with ThreadPoolExecutor(2) as pool:
            decisions = list(pool.map(lambda _: self.owner.post(review + "/approve", approval), range(2)))
        self.assertEqual(decisions[0], decisions[1])
        approved = decisions[0]
        self.assertEqual(approved["state"], "approved")
        self.assertTrue(approved["canUndo"])
        self.assertEqual(self.api.get(route)["payload"],
                         {**note["payload"], "content": "Suggested body"})
        self.assertEqual(len(self.api.get(route + "/history")["items"]), 2)
        self.assertEqual(agent.post(SUBMIT, request, 201), receipt)
        self.owner.delete(GRANTS + "/" + grant)
        self.owner.post(review + "/reject", {}, 409)
        self.owner.post(review + "/undo", approval, 409)
        undo = {"expectedOp": approved["appliedOp"]}
        undone = self.owner.post(review + "/undo", undo)
        self.assertEqual(undone["state"], "undone")
        self.assertEqual(self.owner.post(review + "/undo", undo), undone)
        self.owner.post(review + "/approve", approval, 409)
        self.assertFalse(undone["grantActive"])
        self.assertEqual(self.api.get(route)["payload"], note["payload"])
        self.assertEqual(len(self.api.get("sync")["items"]), 3)
        events = [row["action"] for row in self.owner.get("me/audit")["events"]
                  if row.get("device") == receipt["id"]]
        self.assertEqual(events, ["proposal_undone", "proposal_approved", "proposal_submitted"])

    def test_scoped_submission_cannot_read_write_or_review(self):
        note = self.note()
        agent, _ = self.grant(note, ["title"])
        request = draft(1, title="New")
        route = "records/" + note["id"]
        for patch in ({}, {"source": "system"}, {"deleted": True}, {"title": "x" * 1025},
                      {"content": "x" * 8193}, {"done": "true"}):
            agent.post(SUBMIT, draft(1, **patch), 400)
        for changes in ({"recordId": note["id"]}, {"zoneId": self.personal},
                        {"type": "tupa.task"}, {"expectedOp": self.zone}):
            agent.post(SUBMIT, {**request, **changes}, 400)
        agent.in_zone(self.personal).post(SUBMIT, request, 403)
        agent.in_zone(self.zone).post(SUBMIT, request, 403)
        agent.post(SUBMIT, draft(1, content="Out of scope"), 403)
        agent.post(SUBMIT, draft(1, done=True), 403)
        self.owner.post(SUBMIT, request, 401)
        receipt = agent.post(SUBMIT, request, 201)
        review = REVIEW + "/" + receipt["id"]
        for path in (GRANTS, REVIEW, review, route, "sync", "search", "memory/evidence"):
            agent.get(path, 401)
        agent.rpc(status=401)
        agent.call("PATCH", route, {"patch": request["patch"]}, 401)
        agent.post(review + "/approve", {"expectedOp": self.zone}, 401)
        writer = self.public.as_token(self.owner.post("me/tokens", {"scope": "write"}, 201)["token"])
        writer.get(REVIEW, 403)
        writer.post(review + "/reject", {}, 403)
        self.other.get(review, 404)
        self.other.post(review + "/reject", {}, 404)
        rejected = self.owner.post(review + "/reject", {})
        self.assertEqual(rejected["state"], "rejected")
        self.assertEqual(self.owner.post(review + "/reject", {}), rejected)
        self.owner.post(review + "/approve", {"expectedOp": rejected["expectedOp"]}, 409)
        self.assertEqual(self.api.get(route), note)

    def test_field_allowlist_duplicate_requests_and_stale_edits(self):
        task = self.api.create("tupa.task", {"title": "Review"})
        spec = {"zoneId": self.zone, "recordId": task["id"], "appId": "example.review",
                "fields": ["done"]}
        self.owner.post(GRANTS, {**spec, "zoneId": self.personal}, 404)
        self.other.post(GRANTS, spec, 404)
        self.owner.post(GRANTS, {**spec, "fields": ["content"]}, 422)
        self.owner.post(GRANTS, {**spec, "fields": ["done", "done"]}, 400)
        expense = self.api.create("tupa.expense", {"amount": 100, "currency": "USD"})
        self.owner.post(GRANTS, {**spec, "recordId": expense["id"]}, 422)
        agent, grant = self.grant(task, ["done"])
        request = draft(1, done=False)
        with ThreadPoolExecutor(2) as pool:
            receipts = list(pool.map(lambda _: agent.post(SUBMIT, request, 201), range(2)))
        self.assertEqual(receipts[0], receipts[1])
        first = REVIEW + "/" + receipts[0]["id"]
        second = REVIEW + "/" + agent.post(SUBMIT, draft(2, done=True), 201)["id"]
        before = self.owner.get(first)
        self.assertEqual(before["before"], {})
        approved = self.owner.post(first + "/approve", {"expectedOp": before["expectedOp"]})
        route = "records/" + task["id"]
        self.assertIs(self.api.get(route)["payload"]["done"], False)
        self.owner.post(second + "/approve", {"expectedOp": before["expectedOp"]}, 409)
        self.owner.post(first + "/undo", {"expectedOp": approved["appliedOp"]})
        self.assertNotIn("done", self.api.get(route)["payload"])
        third = REVIEW + "/" + agent.post(SUBMIT, draft(3, done=True), 201)["id"]
        op = self.owner.get(third)["expectedOp"]
        latest = self.owner.post(third + "/approve", {"expectedOp": op})
        newer = self.api.call("PATCH", route, {"patch": {"title": "Local edit"}})
        self.owner.post(third + "/undo", {"expectedOp": latest["appliedOp"]}, 409)
        self.assertEqual(self.api.get(route), newer)
        page = self.owner.get(REVIEW + "?limit=1")
        self.assertEqual(len(page["items"]), 1)
        self.assertEqual(page["next"], page["items"][0]["id"])
        rest = self.owner.get(REVIEW + "?after=" + page["next"])
        items = [row["id"] for row in page["items"] + rest["items"] if row["grantId"] == grant]
        self.assertEqual(len(set(items)), 3)

    def test_revocation_is_permanent_and_deletion_redacts_drafts(self):
        note = self.note()
        request = draft(1, content="Secret proposal")
        agent, grant = self.grant(note, ["content"])
        path = REVIEW + "/" + agent.post(SUBMIT, request, 201)["id"]
        approval = {"expectedOp": self.owner.get(path)["expectedOp"]}
        self.owner.delete(GRANTS + "/" + grant)
        agent.post(SUBMIT, request, 401)
        renewed, _ = self.grant(note, ["content"])
        self.owner.post(path + "/approve", approval, 409)
        self.assertFalse(self.owner.get(path)["grantActive"])
        pending = REVIEW + "/" + renewed.post(SUBMIT, request, 201)["id"]
        route = "records/" + note["id"]
        seq = self.api.get(route + "/history")["items"][0]["seq"]
        self.api.delete(route, 200)
        self.api.post(route + "/restore", {"seq": seq})
        renewed.post(SUBMIT, request, 401)
        for record in (path, pending):
            item = self.owner.get(record)
            self.assertTrue(item["redacted"])
            self.assertIsNone(item["before"])
            self.assertIsNone(item["patch"])
            self.owner.post(record + "/approve", approval, 409)
