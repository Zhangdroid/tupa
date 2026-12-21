"""Owner-only reindex diagnostics never expose handler internals."""

from wire import Case

JOBS = "memory/reindex/jobs"


class JobManagement(Case):
    def test_list_filter_isolation_and_resume_guards(self):
        owner = self.other
        zone = owner.post("zones", {"name": "Diagnostics"}, 201)["id"]
        api = owner.in_zone(zone)
        self.assertEqual(api.get(JOBS), {
            "version": 1, "items": [],
            "counts": {"queued": 0, "running": 0, "succeeded": 0, "failed": 0, "cancelled": 0},
            "recordQueue": {"pending": 0, "failed": 0},
        })
        for query in ("limit=0", "limit=51", "after=*", "state=all", "state=failed&state=running",
                      "lease=secret", "kind=another"):
            api.get(JOBS + "?" + query, 400)
        for key in (zone, self.zone):
            api.post(JOBS, {"key": key}, 202)
            api.settle()
        first = api.get(JOBS + "?limit=1")
        self.assertEqual(first["next"], first["items"][0]["id"])
        second = api.get(JOBS + "?after=" + first["next"] + "&limit=1")
        self.assertNotIn("next", second)
        self.assertEqual(second["counts"]["succeeded"], 2)
        self.assertEqual(api.get(JOBS + "?state=failed")["items"], [])
        items = first["items"] + second["items"]
        self.assertEqual(items, api.get(JOBS + "?state=succeeded")["items"])
        self.assertCountEqual([row["key"] for row in items], [zone, self.zone])
        for row in items:
            self.assertEqual(set(row), {"id", "kind", "key", "state", "attempts", "scheduled",
                                        "createdAt", "updatedAt", "diagnostic", "retryAt", "canResume"})
            self.assertEqual(row["diagnostic"], "finished")
            self.assertIsNone(row["retryAt"])
            self.assertFalse(row["canResume"])
        path = JOBS + "/" + items[0]["id"] + "/resume"
        request = {"expectedUpdatedAt": items[0]["updatedAt"]}
        api.post(path, request, 409)
        api.post(path, {}, 400)
        api.post(path, {**request, "cursor": "reset"}, 400)
        owner.post(path, request, 404)
        self.api.post(path, request, 404)
        self.public.get(JOBS, 401)
        pat = owner.post("me/tokens", {"scope": "write", "zoneId": zone}, 201)
        token = self.public.as_token(pat["token"])
        token.get(JOBS, 403)
        token.post(path, request, 403)
        owner.delete("me/tokens/" + pat["id"])
        self.assertEqual(api.get(JOBS)["items"], items)
