"""Portable owner-only scheduling without relying on a host's scheduler cadence."""

from wire import Case


class Jobs(Case):
    def test_processing_reports_budget_waits_separately_from_failures(self):
        self.note(content="portable scheduling")
        result = self.api.post("memory/process", {"limit": 1})
        self.assertEqual(result["failed"], 0)
        self.assertLessEqual(result["processed"] + result.get("deferred", 0), 1)
        status = self.api.get("memory/status")
        self.assertLessEqual(status.get("deferred", 0), status["pending"])
        self.assertEqual(status["failed"], 0)
        self.assertGreaterEqual(status["indexed"], result.get("deferred", 0))

    def test_dispatch_retry_isolation_and_completion(self):
        note = self.note(content="privatecinnamon")
        self.api.settle()
        collection = "memory/reindex/jobs"
        request = {"key": note["id"]}
        self.api.post(collection, {**request, "zone": self.personal}, 400)
        self.api.post(collection, {**request, "kind": "other"}, 400)
        self.api.post(collection, {"key": "invalid"}, 400)
        first = self.api.post(collection, request, 202)
        self.assertEqual(set(first), {"id", "key", "kind", "state", "scheduled", "attempts",
                                      "createdAt", "updatedAt"})
        path = collection + "/" + first["id"]
        self.assertEqual(first["kind"], "memory.reindex")
        self.assertEqual(first["key"], request["key"])
        self.assertEqual(self.api.post(collection, request, 202)["id"], first["id"])
        self.other.get(path, 404)
        self.owner.get(path, 404)
        self.owner.delete(path, 404)
        self.public.get(path, 401)
        for scope in ("write", "read"):
            issued = self.owner.post("me/tokens", {"zoneId": self.zone, "scope": scope}, 201)
            app = self.public.as_token(issued["token"])
            app.get(path, 403)
            app.delete(path, 403)
            app.post(collection, request, 403)
        self.api.settle()
        done = self.api.get(path)
        self.assertEqual((done["state"], done["scheduled"]), ("succeeded", 1))
        self.assertEqual(self.api.post(collection, request, 202), done)
        self.assertEqual(self.api.delete(path, 200), done)
        self.assertEqual(self.api.post("memory/search", {"q": "privatecinnamon"})["items"][0]
                         ["recordId"], note["id"])

    def test_cancel_is_idempotent_and_terminal(self):
        collection = "memory/reindex/jobs"
        request = {"key": self.zone}
        job = self.api.post(collection, request, 202)
        path = collection + "/" + job["id"]
        result = self.api.delete(path, 200)
        # An automatic host may have claimed and completed this empty scan already.
        self.assertIn(result["state"], ("cancelled", "succeeded"))
        self.assertEqual(self.api.delete(path, 200), result)
        self.api.post("memory/process", {"limit": 1})
        self.assertEqual(self.api.get(path), result)
        self.assertEqual(self.api.post(collection, request, 202), result)
