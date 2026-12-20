import hashlib
import math
import json
import time

from wire import Case


EXAM = {"q": "明天驾照考试几点", "day": "2026-12-21", "timeZone": "America/Los_Angeles"}


class Retrieval(Case):
    def search(self, query):
        self.api.settle()
        return self.api.post("memory/search", query)

    def test_appointment_update_cancellation_and_citations(self):
        def mail(number, subject, body):
            text = "\r\n".join([
                "From: Office <office@example.test>",
                f"Subject: {subject}",
                f"Message-ID: <{number}@example.test>",
                f"Date: Fri, 18 Dec 2026 0{number}:00:00 -0800",
                "Content-Type: text/plain; charset=utf-8", "",
                "Confirmation ID: AB1234", body,
            ])
            return self.api.post("import", {"format": "eml", "content": text})["items"][0]

        original = mail(1, "DMV appointment", "December 21, 2026 at 10:30 AM PST")
        self.assertEqual(self.search(EXAM)["answer"]["state"], "unverified")
        latest = mail(2, "DMV rescheduled", "Road test on December 21, 2026 at 2:15 PM PST")
        for q in (EXAM["q"], "What time is my driving test?"):
            result = self.search({**EXAM, "q": q, "limit": 1})
            answer, item = result["answer"], result["items"][0]
            self.assertEqual(answer["state"], "match")
            self.assertEqual(answer["recordId"], latest["id"])
            self.assertEqual(answer["zoneId"], self.zone)
            self.assertEqual(answer["localTime"], "14:15")
            self.assertEqual(answer["start"], "2026-12-21T22:15:00.000Z")
            self.assertEqual(answer["revision"], item["revision"])
            self.assertEqual(item["recordId"], latest["id"])
            self.assertIn("2:15 PM", item["excerpt"])
        mail(3, "DMV appointment cancelled", "Cancelled.")
        result = self.search(EXAM)
        self.assertEqual(result["answer"]["state"], "no_confirmed_match")
        self.assertTrue({original["id"], latest["id"]}.isdisjoint(i["recordId"] for i in result["items"]))

    def test_day_boundary_and_ambiguity_before_limit(self):
        for start in ("2026-12-21T07:59:00Z", "2026-12-22T08:00:00Z"):
            self.api.create("tupa.event", {"title": "Road test", "start": start})
        self.assertEqual(self.search(EXAM)["answer"]["state"], "no_confirmed_match")
        for hour in ("10", "14"):
            self.api.create("tupa.event", {"title": "Drive test", "start": f"2026-12-21T{hour}:00:00-08:00"})
        self.assertEqual(self.search({**EXAM, "limit": 1})["answer"]["state"], "ambiguous")

    def test_bilingual_city_relevance_and_coordinates(self):
        data = b"fixture"
        asset = hashlib.sha256(data).hexdigest()
        self.api.call("PUT", "assets/" + asset, data, 201)
        hotel = self.api.create("tupa.email", {"subject": "Reservation", "from": "host@example.test",
                                               "body": "Our hotel in San Francisco"})
        caption = self.api.create("tupa.photo", {"assetId": asset, "caption": "金门大桥"})
        mail = self.api.create("tupa.email", {"subject": "三藩市游记", "from": "me@example.test"})
        gps = self.api.create("tupa.photo", {"assetId": asset, "location": {"lat": 37.775, "lng": -122.42}})
        self.api.create("tupa.photo", {"assetId": asset, "location": {"lat": 37.62, "lng": -122.38}})
        for noise in ("Golden retriever adoption", "San Diego", "Bridge maintenance", "SF short fiction"):
            self.note(noise)
        required = {hotel["id"], caption["id"], mail["id"]}
        if self.scale:
            titles = ["Golden retriever", "San Diego", "Bridge repairs", "Garden work",
                      "Gate access", "Test report", "Festival", "Weekly summary"]
            seed, batch = 42, []
            started = time.monotonic()
            for index in range(self.scale):
                seed = (1664525 * seed + 1013904223) & 0xFFFFFFFF
                batch.append({
                    "id": f"01905000-0000-7000-8000-{index:012x}",
                    "op": f"01905000-0000-7000-9000-{index:012x}",
                    "type": "tupa.note",
                    "patch": {"title": titles[seed >> 29], "content": f"Entry {index}"},
                })
                if len(batch) == 10 or index + 1 == self.scale:
                    self.api.post("sync", {"operations": batch})
                    batch.clear()
                    if (index + 1) % 1000 == 0:
                        self.api.settle()
            self.api.settle()
            self.metrics["writeAndIndexMs"] = round(1000 * (time.monotonic() - started))
        self.api.settle()
        timings = []
        for iteration in range(21 if self.scale else 1):
            for lang, q in (("zh", "旧金山相关照片与邮件"), ("en", "San Francisco")):
                started = time.monotonic()
                hits = self.api.post("memory/search", {"q": q, "limit": 10})["items"]
                if iteration:
                    timings.append(1000 * (time.monotonic() - started))
                ids = {item["recordId"] for item in hits}
                relevant = required | {gps["id"]}
                self.metrics[lang] = {"recallAt10": len(ids & relevant) / len(relevant),
                                      "returnedPrecisionAt10": len(ids & relevant) / max(len(hits), 1)}
                self.assertTrue(required <= ids <= relevant)
                self.assertEqual(len(ids), len(hits))
        if timings:
            self.metrics["cityP95Ms"] = round(sorted(timings)[math.ceil(0.95 * len(timings)) - 1], 2)
        near = self.api.get("search?type=tupa.photo&lat=37.775&lng=-122.42&km=1")
        self.assertEqual(near["items"], [gps])

    def test_edit_delete_and_reindex(self):
        note = self.note(content="Orchid")
        path = "records/" + note["id"]
        first = self.search({"q": "orchid"})["items"][0]
        self.api.call("PATCH", path, {"patch": {"content": "Lily"}})
        self.assertEqual(self.api.post("memory/search", {"q": "orchid"})["items"], [])
        self.api.post("memory/reindex", {})
        second = self.search({"q": "lily"})["items"][0]
        self.assertNotEqual(first["revision"], second["revision"])
        self.api.delete(path, 200)
        self.assertEqual(self.api.post("memory/search", {"q": "lily"})["items"], [])


class AppGrants(Case):
    def setUp(self):
        super().setUp()
        self.message = self.api.create("tupa.email", {
            "subject": "Hotel booking", "from": "host@example.test",
            "body": "Private door code SAGE-8912-WINTER. Arrive December 21, 2026 at 3:00 PM.",
            "timeZone": "America/Los_Angeles",
        })
        self.api.settle()
        hit = self.api.post("memory/search", {"q": "hotel", "day": EXAM["day"],
                                               "timeZone": EXAM["timeZone"]})["items"][0]
        self.time = next(item for item in hit["evidence"] if item["ref"]["kind"] == "event.time")
        self.excerpt = next(item for item in hit["evidence"] if item["ref"]["kind"] == "excerpt")
        self.spec = {"appId": "example.trips", "zoneId": self.zone, "sources": [self.time["ref"]]}

    def issue(self, **changes):
        grant = self.owner.post("me/app-grants", {**self.spec, **changes}, 201)
        return self.public.as_token(grant["token"]), grant["id"]

    def test_time_only_means_no_inbox_or_search_or_mcp(self):
        app, grant = self.issue()
        result = app.get("memory/evidence")
        self.assertEqual(result, {"version": 1, "items": [self.time]})
        self.assertEqual(self.time["value"], "2026-12-21T23:00:00.000Z")
        self.assertEqual(self.time["ref"]["recordId"], self.message["id"])
        self.assertEqual(self.time["ref"]["anchor"], "event.start")
        self.assertEqual(self.time["ref"]["method"], "text")
        self.assertNotRegex(json.dumps(result), "SAGE-8912-WINTER|host@example|Hotel|Private")
        for path in ("records/" + self.message["id"], "records", "assets", "sync", "search?q=door",
                     "memory/status", "zones", "me/app-grants"):
            app.get(path, 403)
        app.post("memory/search", {"q": "door"}, 403)
        app.post("me/app-grants", self.spec, 403)
        app.in_zone(self.personal).get("memory/evidence", 403)
        app.rpc(status=403)
        self.owner.delete("me/app-grants/" + grant)
        app.get("memory/evidence", 401)

    def test_mcp_opt_in_independent_revocation_and_stale_revision(self):
        agent, grant = self.issue(appId="example.agent", allowMcp=True)
        reader, other = self.issue(sources=[self.excerpt["ref"]])
        listed = self.owner.get("me/app-grants")["items"]
        self.assertTrue({grant, other} <= {g["id"] for g in listed})
        self.assertTrue(all("token" not in g for g in listed))
        self.assertEqual([tool["name"] for tool in agent.rpc()["result"]["tools"]], ["list_evidence"])
        rpc = agent.rpc("list_evidence")
        content = rpc["result"]["content"]
        self.assertEqual(len(content), 1)
        self.assertEqual(json.loads(content[0]["text"]), {"version": 1, "items": [self.time]})
        self.assertNotIn("SAGE-8912-WINTER", json.dumps(rpc))
        self.owner.delete("me/app-grants/" + grant)
        agent.rpc(status=401)
        self.assertEqual(reader.get("memory/evidence")["items"], [self.excerpt])
        self.api.call("PATCH", "records/" + self.message["id"], {"patch": {"body": "Replacement secret"}})
        self.api.settle()
        self.assertEqual(reader.get("memory/evidence")["items"], [])
        self.owner.post("me/app-grants", self.spec, 409)

    def test_reject_mixed_or_tampered_selections(self):
        forged = {**self.excerpt["ref"], "digest": "0" * 64}
        self.owner.post("me/app-grants", {**self.spec, "sources": [self.time["ref"], forged]}, 409)
        self.owner.post("me/app-grants", {**self.spec, "zoneId": self.personal}, 400)
        self.other.post("me/app-grants", self.spec, 404)
        self.owner.post("me/tokens", self.spec, 400)
        self.assertFalse(any(grant["zoneId"] == self.zone for grant in self.owner.get("me/app-grants")["items"]))
