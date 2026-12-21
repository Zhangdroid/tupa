"""An installed declaration makes any record type a first-class, separately permitted type."""

import json

from wire import Case


APPS = "me/apps/"
PRACTICE = "example.piano.practice"
WORKOUT = "example.fitness.workout"
PIANO = {
    "version": 2, "appId": "example.piano", "access": [{"type": "tupa.task", "mode": "read"}],
    "types": {PRACTICE: {"title": "piece", "start": "playedAt",
                         "shares": ["piece", "minutes"], "suggests": ["minutes"]}},
}
FITNESS = {
    "version": 2, "appId": "example.fitness",
    "access": [{"type": PRACTICE, "fields": ["piece", "minutes"]}],
    "types": {WORKOUT: {"title": "name", "start": "at", "shares": [], "suggests": []}},
}
SESSION = {"piece": "Clair de Lune", "playedAt": "2026-03-04T02:30:00Z", "minutes": 40,
           "notes": "Private remark"}


def request_id(number):
    return "01890a5d-ac96-774b-bcce-" + str(number).zfill(12)


class Apps(Case):
    def setUp(self):
        self.issuer = self.other
        self.zone = self.issuer.post("zones", {"name": self.id()}, 201)["id"]
        self.api = self.issuer.in_zone(self.zone)
        for app in (PIANO, FITNESS):
            self.install(app)

    def install(self, app, status=200):
        return self.issuer.call("PUT", APPS + app["appId"], app, status)

    def connect(self, app, access=(), status=201):
        grant = self.issuer.post(APPS + app + "/credentials",
                                 {"zoneId": self.zone, "access": list(access)}, status)
        return (self.public.as_token(grant["token"]), grant) if status == 201 else None

    def test_declaration_is_data_and_requires_a_login(self):
        listed = self.issuer.get("me/apps")
        self.assertEqual(listed["version"], 1)
        self.assertEqual([item["manifest"] for item in listed["items"]], [FITNESS, PIANO])
        self.assertEqual(self.owner.get("me/apps")["items"], [])
        self.assertEqual(self.install(PIANO)["manifest"], PIANO)
        self.public.get("me/apps", 401)
        pat = self.issuer.post("me/tokens", {}, 201)
        self.public.as_token(pat["token"]).get("me/apps", 403)
        self.issuer.delete("me/tokens/" + pat["id"])
        for change in ({"version": 1}, {"entrypoint": "https://example.invalid/run.js"},
                       {"types": {"example.other.item": {}}}, {"types": {"tupa.note": {}}},
                       {"types": {PRACTICE: {"start": "$.payload.start"}}},
                       {"access": [{"type": "tupa.purchase", "mode": "read"}]},
                       {"access": [{"type": WORKOUT, "mode": "read"}]}):
            self.install({**PIANO, **change}, 400)
        self.install({**PIANO, "appId": "tupa.piano", "types": {}}, 400)
        self.install({**PIANO, "appId": "example.piano.practice", "types": {}}, 409)
        self.issuer.call("PUT", APPS + "example.other", PIANO, 400)
        self.connect("example.missing", status=404)

    def test_credential_is_bounded_by_record_type(self):
        note = self.api.create("tupa.note", {"title": "Diary", "content": "Hidden"})
        task = self.api.create("tupa.task", {"title": "Tune piano"})
        app, _ = self.connect("example.piano")
        mine = app.create(PRACTICE, SESSION)
        route = "records/" + mine["id"]
        app.call("PATCH", route, {"patch": {"minutes": 45}})
        self.assertEqual(self.api.get(route)["payload"]["minutes"], 45)
        self.assertEqual(len(app.get(route + "/history")["items"]), 2)
        for path in ("records", "timeline", "search?q=clair"):
            self.assertEqual([r["id"] for r in app.get(path)["items"]], [mine["id"]])
        self.assertEqual(app.get("search?q=hidden")["items"], [])
        self.assertEqual({i["record"]["type"] for i in app.get("sync")["items"]}, {PRACTICE})
        for hidden in (note, task):
            path = "records/" + hidden["id"]
            app.get(path, 404)
            app.get(path + "/history", 404)
            app.call("PATCH", path, {"patch": {"title": "x"}}, 404)
            app.call("DELETE", path, status=404)
        app.create("tupa.note", {"title": "x", "content": ""}, 403)
        app.create(WORKOUT, {"name": "Run"}, 403)
        for path in ("me", "me/apps", "zones", "storage", "memory/evidence", "memory/status",
                     route + "/related", "timeline/history", "assets/" + "a" * 64):
            app.get(path, (401, 403))
        app.post("memory/search", {"q": "Hidden"}, 403)
        app.rpc(status=403)
        app.in_zone(self.personal_zone()).get("records", 403)

        # Whole-record access to a built-in type is a separate, visible choice.
        self.connect("example.piano", [{"type": "tupa.note", "mode": "read"}], 422)
        self.connect("example.piano", [{"type": "tupa.task", "mode": "write"}], 422)
        reader, _ = self.connect("example.piano", [{"type": "tupa.task", "mode": "read"}])
        self.assertEqual(reader.get("records/" + task["id"]), task)
        reader.call("PATCH", "records/" + task["id"], {"patch": {"done": True}}, 403)
        reader.get("records/" + note["id"], 404)

    def personal_zone(self):
        return self.issuer.get("me")["zoneId"]

    def test_ongoing_field_sharing_and_revocation(self):
        source, _ = self.connect("example.piano")
        app, grant = self.connect("example.fitness", [{"type": PRACTICE, "fields": ["minutes"]}])
        path = "app/shared?type=" + PRACTICE
        first = source.create(PRACTICE, SESSION)
        second = source.create(PRACTICE, {**SESSION, "minutes": 20})
        page = app.get(path)
        self.assertEqual(page["fields"], ["minutes"])
        self.assertEqual({i["id"]: i["values"] for i in page["items"]},
                         {first["id"]: {"minutes": 40}, second["id"]: {"minutes": 20}})
        start = app.get(path + "&limit=1")
        rest = app.get(path + "&limit=1&after=" + start["next"])
        self.assertEqual(start["items"] + rest["items"], page["items"])
        self.assertNotIn("next", rest)
        app.get("records/" + first["id"], 404)
        source.get("app/shared?type=" + WORKOUT, 403)
        self.issuer.get(path, 403)
        shared = PIANO["types"][PRACTICE]
        self.install({**PIANO, "types": {PRACTICE: {**shared, "shares": ["piece"]}}})
        app.get(path, 403)
        self.install(PIANO)
        app.get(path)
        group = next(a for a in self.issuer.get("me/authorizations")["apps"]
                     if a["appId"] == "example.fitness")
        self.assertIn(grant["id"], [g["id"] for g in group["grants"]])
        self.issuer.post("me/authorizations/revoke", {"appId": "example.fitness"}, 204)
        app.get(path, 401)
        self.issuer.delete(APPS + "example.piano")
        source.get("sync", 401)
        self.assertEqual(self.api.get("records/" + first["id"]), first)

    def test_memory_and_mcp_are_separate_opt_ins(self):
        notes = {"type": "tupa.note", "mode": "read"}
        agent = "example.assistant"
        self.install({"version": 2, "appId": agent, "types": {}, "access": [
            notes, {"type": PRACTICE, "fields": ["piece", "minutes"]}]})
        note = self.api.create("tupa.note", {"title": "Tea", "content": "Private teapot"})
        task = self.api.create("tupa.task", {"title": "Private task"})
        played = self.api.create(PRACTICE, SESSION)
        self.api.settle()

        def connect(*access, **switches):
            grant = self.issuer.post(APPS + agent + "/credentials", {
                "zoneId": self.zone, "access": list(access), **switches}, 201)
            return self.public.as_token(grant["token"]), grant

        def call(app, name, args=None):
            return json.loads(app.rpc(name, args)["result"]["content"][0]["text"])

        def tools(app):
            return {tool["name"] for tool in app.rpc()["result"]["tools"]}

        query = {"q": "private"}
        plain, _ = connect(notes)
        plain.post("memory/search", query, 403)
        plain.get("app/memories", 403)
        plain.rpc(status=403)
        only_mcp, _ = connect(notes, allowMcp=True)
        self.assertNotIn("search_memory", tools(only_mcp))
        only_memory, _ = connect(notes, allowMemory=True)
        only_memory.rpc(status=403)
        self.assertEqual(only_memory.get("app/memories")["items"], [])

        app, grant = connect(notes, allowMemory=True, allowMcp=True)
        self.assertTrue(grant["allowMemory"] and grant["allowMcp"])
        self.assertFalse(tools(app) & {"create_record", "update_record", "create_note",
                                       "create_relation", "get_file", "list_files"})
        found = app.post("memory/search", query)
        self.assertEqual([i["recordId"] for i in found["items"]], [note["id"]])
        self.assertEqual(call(app, "search_memory", query)["items"], found["items"])
        event = self.issuer.get("me/access-audit?limit=1")["items"][0]
        self.assertEqual((event["recipient"], event["appId"], event["source"], event["purpose"],
                          event["grantId"], event["result"]),
                         ("app", agent, "mcp", "search_memory", grant["id"], "ok"))
        self.assertEqual(call(app, "get_record", {"id": note["id"]}), note)
        self.assertTrue(app.rpc("get_record", {"id": task["id"]})["result"]["isError"])

        # One field is searchable. Its record's other text and time stay hidden.
        partial, _ = connect({"type": PRACTICE, "fields": ["piece"]},
                             allowMemory=True, allowMcp=True)
        self.assertEqual(partial.post("memory/search", query)["items"], [])
        hit, = partial.post("memory/search", {"q": "Clair de Lune"})["items"]
        self.assertEqual((hit["recordId"], hit["event"]), (played["id"], None))
        self.assertNotIn(SESSION["playedAt"][:10], json.dumps(hit))
        shared = PIANO["types"][PRACTICE]
        self.install({**PIANO, "types": {PRACTICE: {**shared, "shares": ["minutes"]}}})
        self.assertEqual(partial.post("memory/search", {"q": "Clair de Lune"})["items"], [])

        self.issuer.post("me/authorizations/revoke", {"appId": agent}, 204)
        app.rpc(status=401)
        app.post("memory/search", query, 401)

    def test_declared_dates_and_suggestions(self):
        record = self.api.create(PRACTICE, SESSION)
        self.api.settle()
        found = self.api.post("memory/search", {
            "q": "Clair de Lune", "day": "2026-03-03", "timeZone": "America/Los_Angeles"})
        self.assertEqual(found["answer"]["state"], "match")
        self.assertEqual(found["answer"]["recordId"], record["id"])
        self.assertEqual(found["answer"]["localTime"], "18:30")
        self.assertEqual(found["items"][0]["title"], "Clair de Lune")

        target = {"appId": "example.coach", "zoneId": self.zone, "recordId": record["id"]}
        self.issuer.post("me/proposal-grants", {**target, "fields": ["notes"]}, 422)
        grant = self.issuer.post("me/proposal-grants", {**target, "fields": ["minutes"]}, 201)
        agent = self.public.as_token(grant["token"])
        agent.post("ai/proposals", {"requestId": request_id(1), "patch": {"notes": "x"}}, 403)
        agent.post("ai/proposals", {"requestId": request_id(1), "patch": {"minutes": [1]}}, 400)
        receipt = agent.post("ai/proposals",
                             {"requestId": request_id(1), "patch": {"minutes": 50}}, 201)
        review = "me/proposals/" + receipt["id"]
        detail = self.issuer.get(review)
        self.assertEqual((detail["before"], detail["patch"]), ({"minutes": 40}, {"minutes": 50}))
        self.issuer.post(review + "/approve", {"expectedOp": detail["expectedOp"]})
        self.assertEqual(self.api.get("records/" + record["id"])["payload"]["minutes"], 50)
