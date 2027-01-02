"""Planning never authorizes a model or sends an inference request."""
import json

from wire import Case


class InferencePlan(Case):
    def test_background_totals_require_an_owner_session(self):
        self.other.get("ai/background", 403)
        status = self.owner.get("ai/background")
        self.assertEqual(set(status), {"month", "resetsAt", "privacy", "limits", "calls",
                                       "reservedMicros", "tasks"})
        self.assertEqual({t["task"] for t in status["tasks"]},
                         {"ocr", "vision", "transcribe", "embed", "chat"})
        for task in status["tasks"]:
            self.assertEqual(set(task), {"task", "limits", "calls", "remoteCalls",
                                         "largeCalls", "reservedMicros"})
            self.assertGreaterEqual(task["calls"], task["remoteCalls"])
        for key in ("calls", "reservedMicros"):
            self.assertEqual(status[key], sum(t[key] for t in status["tasks"]))

    def test_plan_is_owner_only_and_cannot_act_as_approval(self):
        request = {"version": 1, "model": "missing-fixture-model", "task": "ocr",
                   "input": {"mime": "image/png", "data": "YWJjZA=="}}
        self.other.post("ai/plan", request, 403)
        self.owner.post("ai/plan", request, 404)
        self.owner.post("ai/plan", {**request, "approvedEndpoint": "https://example.invalid"}, 400)
        self.owner.post("ai/plan", {**request, "expectedPlan": "0" * 64}, 400)
        for profile in self.owner.get("ai/models")["items"]:
            if profile["protocol"] == "tesseract" and "ocr" in profile["tasks"]:
                selected = {**request, "model": profile["id"]}
                plan = self.owner.post("ai/plan", selected)
                self.assertEqual(plan["destination"], "in-process")
                self.assertFalse(plan["requiresApproval"])
                self.assertNotIn("YWJjZA==", json.dumps(plan))
                self.assertRegex(plan["fingerprint"], r"^[a-f0-9]{64}$")
                self.assertEqual(self.owner.post("ai/plan", selected), plan)
                self.assertEqual(plan["inputBytes"], len(json.dumps(request["input"], separators=(",", ":"))))
