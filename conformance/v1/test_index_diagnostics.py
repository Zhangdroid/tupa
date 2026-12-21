"""A terminal document skip is visible but cannot authorize another model run."""

import hashlib
import json
from wire import Case

INDEX = "memory/index/records"
RETRY = INDEX + "/retry"


class IndexDiagnostics(Case):
    def test_lookup_partial_pages_and_no_blind_retry(self):
        note = self.note()
        data = b"\xffinvalid utf8"
        digest = hashlib.sha256(data).hexdigest()
        self.api.call("PUT", "assets/" + digest, data, 201)
        docs = [self.api.create("tupa.document", {"assetId": digest, "mime": "text/plain",
                                                "title": "Private document"}) for _ in range(2)]
        self.api.settle()
        empty = {"version": 1, "zoneId": self.zone, "items": []}
        self.assertEqual(self.api.get(INDEX), empty)
        self.assertEqual(self.api.get(INDEX + "?state=pending"), empty)
        one = self.api.get(INDEX + "?recordId=" + note["id"])["items"]
        self.assertEqual(len(one), 1)
        self.assertEqual(one[0], {"id": note["id"], "revision": one[0]["revision"],
                                   "state": "indexed", "diagnostic": "indexed", "attempts": 0,
                                   "issue": None, "retryAt": None, "expectedDue": None})
        first = self.api.get(INDEX + "?state=partial&limit=1")
        last = self.api.get(INDEX + "?state=partial&limit=1&after=" + first["next"])
        self.assertNotIn("next", last)
        results = first["items"] + last["items"]
        self.assertEqual([item["id"] for item in results], sorted(doc["id"] for doc in docs))
        self.assertEqual(first["next"], results[0]["id"])
        self.assertNotIn(digest, json.dumps(results))
        for item in results:
            self.assertEqual(item, {"id": item["id"], "revision": item["revision"],
                                    "state": "partial", "diagnostic": "partial", "attempts": 0,
                                    "issue": "unreadable_document", "retryAt": None, "expectedDue": None})
        row = {"id": results[0]["id"], "revision": results[0]["revision"], "expectedDue": 0}
        body = {"zoneId": self.zone, "items": [row]}
        self.api.post(RETRY, body, 409)
        self.owner.post(RETRY, body, 403)
        self.other.in_zone(self.zone).get(INDEX, 404)
        self.assertEqual(self.owner.get(INDEX + "?recordId=" + row["id"])["items"], [])
        for invalid in ({"items": []}, {"items": [row, row]}, {"items": [row] * 21},
                        {"all": True}, {"items": [{**row, "attempts": 0}]}):
            self.api.post(RETRY, {**body, **invalid}, 400)
        for query in ("state=all", "limit=51", "after=bad", "limit=2&limit=1", "lease=true",
                      "recordId=" + row["id"] + "&state=failed"):
            self.api.get(INDEX + "?" + query, 400)
        self.public.get(INDEX, 401)
        pat = self.other.post("me/tokens", {"scope": "write"}, 201)
        writer = self.public.as_token(pat["token"])
        writer.get(INDEX, 403)
        writer.post(RETRY, body, 403)
        self.other.delete("me/tokens/" + pat["id"])
        self.api.delete("records/" + row["id"], 200)
        self.assertEqual(self.api.get(INDEX + "?recordId=" + row["id"]), empty)
        self.api.post(RETRY, body, 409)
