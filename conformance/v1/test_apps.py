"""An installed declaration makes any record type a first-class, separately permitted type."""

import base64
import hashlib
from http.client import HTTPConnection, HTTPSConnection
import json
from urllib.parse import parse_qs, urlencode, urlsplit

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

    def test_app_watch_sees_whole_record_grants_and_deletions_only(self):
        piano, _ = self.connect("example.piano")
        reader, _ = self.connect("example.piano", [{"type": "tupa.task", "mode": "read"}])
        fields, _ = self.connect("example.fitness", [{"type": PRACTICE, "fields": ["piece"]}])
        watch = "sync/watch?waitMs=0&cursor="
        task = self.api.create("tupa.task", {"title": "Tune piano"})
        self.assertEqual(piano.get(watch + "0"), {"changed": False})
        self.assertEqual(reader.get(watch + "0"), {"changed": True})
        self.api.create(PRACTICE, SESSION)
        self.assertEqual(piano.get(watch + "0"), {"changed": True})
        self.assertEqual(fields.get(watch + "0"), {"changed": False})
        cursor = str(reader.get("sync")["cursor"])
        self.api.create("tupa.note", {"title": "Other", "content": "Not shared"})
        self.assertEqual(reader.get(watch + cursor), {"changed": False})
        self.api.delete("records/" + task["id"], 200)
        self.assertEqual(reader.get(watch + cursor), {"changed": True})
        self.assertEqual(piano.get(watch + cursor), {"changed": False})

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

    def test_creation_templates_are_explicit_and_dont_grant_assistant_access(self):
        directory = "example.piano.list"
        template = {"label": "Practice", "directory": directory, "fields": ["piece", "minutes"]}
        spec = {"title": "piece", "fields": {"piece": {"type": "text", "required": True},
                                              "minutes": {"type": "integer"}}, "creates": template}
        for change in ({"directory": WORKOUT}, {"directory": PRACTICE},
                       {"fields": ["minutes"]}, {"fields": ["piece", "extra"]}):
            invalid = {**spec, "creates": {**template, **change}}
            self.install({**PIANO, "types": {directory: {}, PRACTICE: invalid}}, 400)
        installed = self.install({**PIANO, "types": {directory: {}, PRACTICE: spec}})
        self.assertEqual(installed["manifest"]["types"][PRACTICE]["creates"], template)
        app, _ = self.connect(PIANO["appId"])
        app.get("change-sets", 403)
        app.post("assistant/questions", {"text": "Save"}, 403)
        self.assertEqual(app.get("sync")["items"], [])

    def test_optional_fields_apply_after_merge_without_rewriting_history(self):
        app, _ = self.connect(PIANO["appId"])
        old = app.create(PRACTICE, {"minutes": "unknown", "extra": {"edition": 3}})
        fields = {"piece": {"type": "text", "required": True},
                  "minutes": {"type": "integer"}, "playedAt": {"type": "datetime"},
                  "finished": {"type": "boolean"}, "day": {"type": "date"},
                  "score": {"type": "number"}, "folder": {"type": "uuid"}}
        spec = {**PIANO["types"][PRACTICE], "fields": fields}
        self.install({**PIANO, "types": {PRACTICE: {**spec, "memory": "minutes"}}}, 400)
        self.install({**PIANO, "types": {PRACTICE: spec}})
        for patch in ({"minutes": 1.5}, {"finished": 1}, {"playedAt": "2026-01-01"},
                      {"day": "2026-02-29"}, {"score": "5"}, {"folder": "shelf"}):
            app.create(PRACTICE, {**SESSION, **patch}, 422)
        self.api.create(PRACTICE, {"minutes": 5}, 422)
        route = "records/" + old["id"]
        self.assertEqual(app.get(route), old)
        app.call("PATCH", route, {"patch": {"finished": False}})
        app.call("PATCH", route, {"patch": {"minutes": 20, "piece": "Etude"}})
        app.call("PATCH", route, {"patch": {}, "unset": ["piece"]}, 422)
        before = app.get("sync")
        op = {"op": request_id(872), "id": old["id"], "patch": {"minutes": "90"}}
        self.assertEqual(app.post("sync", {"operations": [op]}, 422),
                         {"error": "invalid_app_fields", "failedIndex": 0})
        self.assertEqual(app.get("sync"), before)
        self.assertEqual(app.get(route)["payload"], {"extra": {"edition": 3},
                         "minutes": 20, "piece": "Etude", "finished": False})
        app.delete(route, 200)

    def test_reassigning_roles_never_releases_old_private_metadata(self):
        hidden = {**PIANO["types"][PRACTICE], "title": "notes", "start": "privateAt"}
        self.install({**PIANO, "types": {PRACTICE: hidden}})
        self.api.create(PRACTICE, {**SESSION, "privateAt": "2024-01-01T00:00:00Z"})
        self.api.settle()
        self.install({**PIANO, "types": {PRACTICE: {
            **PIANO["types"][PRACTICE], "shares": ["piece", "playedAt"]}}})
        access = [{"type": PRACTICE, "fields": ["piece", "playedAt"]}]
        self.install({**FITNESS, "access": access})
        grant = self.issuer.post(APPS + FITNESS["appId"] + "/credentials",
                                 {"zoneId": self.zone, "access": access, "allowMemory": True}, 201)
        reader = self.public.as_token(grant["token"])
        for settled in (False, True):
            if settled:
                self.api.settle()
            page = reader.post("memory/search", {"q": "Clair"})
            self.assertNotIn("Private remark", json.dumps(page))
            self.assertNotIn("2024-01-01", json.dumps(page))
        hit, = page["items"]
        self.assertEqual(hit["title"], SESSION["piece"])
        self.assertTrue(hit["event"]["start"].startswith("2026-03-04"))
        self.issuer.delete(APPS + FITNESS["appId"] + "/credentials/" + grant["id"])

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

    def test_memory_context_for_an_assistant(self):
        agent = "example.assistant"
        notes = {"type": "tupa.note", "mode": "read"}
        self.install({"version": 2, "appId": agent, "types": {}, "access": [notes]})
        note = self.api.create("tupa.note", {"title": "Teapot", "content": "The blue teapot leaks."})
        self.api.create("tupa.task", {"title": "Sell the blue teapot"})
        self.api.settle()
        grant = self.issuer.post(APPS + agent + "/credentials", {
            "zoneId": self.zone, "access": [notes], "allowMemory": True, "allowMcp": True}, 201)
        app = self.public.as_token(grant["token"])
        query = {"q": "blue teapot"}
        context = app.post("memory/context", query)
        self.assertEqual(context["state"], "found")
        source, = context["sources"]
        self.assertEqual((source["number"], source["recordId"]), (1, note["id"]))
        self.assertIn("The blue teapot leaks.", [p["excerpt"] for p in source["passages"]])
        self.assertIn("The blue teapot leaks.", context["text"])
        called = app.rpc("get_context", query)["result"]["content"][0]["text"]
        self.assertEqual(json.loads(called), context)
        nothing = app.post("memory/context", {"q": "snowboard"})
        self.assertEqual((nothing["state"], nothing["sources"]), ("none", []))
        self.assertEqual(len(self.api.post("memory/context", query)["sources"]), 2)
        app.post("memory/context", {**query, "scope": "all"}, 400)
        plain = self.issuer.post(APPS + agent + "/credentials", {
            "zoneId": self.zone, "access": [notes]}, 201)
        self.public.as_token(plain["token"]).post("memory/context", query, 403)

    def http(self, method, path, headers=None, body=None):
        """Read the headers and forms that OAuth uses. wire.Client is JSON only."""
        origin = self.public.origin
        secure = origin.scheme == "https"
        conn = (HTTPSConnection if secure else HTTPConnection)(
            origin.hostname, origin.port, timeout=30)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            res = conn.getresponse()
            raw = res.read()
            return res.status, res.headers.get("WWW-Authenticate") or "", raw
        finally:
            conn.close()

    def test_ai_clients_connect_through_oauth(self):
        metadata = "/.well-known/oauth-authorization-server"
        _, challenge, _ = self.http("POST", "/mcp")
        if self.http("GET", metadata)[0] != 200:
            # A host without an approval page must not advertise a sign-in.
            self.assertNotIn("resource_metadata", challenge)
            self.issuer.post("me/connections/preview", {"request": {}}, 404)
            return
        self.assertIn("resource_metadata=", challenge)
        server = self.public.get(metadata)
        resource = self.public.get("/.well-known/oauth-protected-resource/mcp")
        self.assertEqual(resource["authorization_servers"], [server["issuer"]])
        self.assertEqual(server["code_challenge_methods_supported"], ["S256"])

        def token(**fields):
            status, _, raw = self.http(
                "POST", urlsplit(server["token_endpoint"]).path,
                {"Content-Type": "application/x-www-form-urlencoded"}, urlencode(fields))
            return status, json.loads(raw)

        callback = "https://assistant.example/callback"
        register = urlsplit(server["registration_endpoint"]).path
        self.public.post(register, {"redirect_uris": ["http://assistant.example/callback"]}, 400)
        client = self.public.post(
            register, {"client_name": "Assistant", "redirect_uris": [callback]}, 201)["client_id"]
        verifier = "conformance-verifier-" + "x" * 32
        digest = hashlib.sha256(verifier.encode()).digest()
        request = {
            "response_type": "code", "client_id": client, "redirect_uri": callback,
            "code_challenge": base64.urlsafe_b64encode(digest).decode().rstrip("="),
            "code_challenge_method": "S256", "state": "a b&c", "resource": resource["resource"]}
        approval = {"request": request, "zoneId": self.zone,
                    "access": [{"type": "tupa.note", "mode": "read"}]}
        self.public.post("me/connections", approval, 401)
        self.issuer.post("me/connections/preview", {
            "request": {**request, "redirect_uri": "https://other.example/"}}, 400)
        shown = self.issuer.post("me/connections/preview", {"request": request})
        self.assertEqual((shown["redirectHost"], shown["local"]), ("assistant.example", False))
        self.issuer.post("me/connections", {
            **approval, "access": [{"type": "tupa.note", "mode": "write"}]}, 400)

        def approve():
            sent = urlsplit(self.issuer.post("me/connections", approval, 201)["redirectUrl"])
            query = {k: v[0] for k, v in parse_qs(sent.query).items()}
            self.assertEqual((query["state"], query["iss"]), ("a b&c", server["issuer"]))
            return {"grant_type": "authorization_code", "client_id": client,
                    "redirect_uri": callback, "code": query["code"], "code_verifier": verifier}

        note = self.api.create("tupa.note", {"title": "Tea", "content": "Shared"})
        task = self.api.create("tupa.task", {"title": "Private"})
        code = approve()
        self.assertEqual(token(**{**code, "code_verifier": "y" * 43})[0], 400)
        status, first = token(**code)
        self.assertEqual(status, 200)
        app = self.public.as_token(first["access_token"])
        read = app.rpc("get_record", {"id": note["id"]})["result"]["content"][0]["text"]
        self.assertEqual(json.loads(read), note)
        self.assertTrue(app.rpc("get_record", {"id": task["id"]})["result"]["isError"])
        app.get("records/" + note["id"], 403)
        app.get("sync", 403)

        status, second = token(grant_type="refresh_token", client_id=client,
                               refresh_token=first["refresh_token"])
        self.assertEqual(status, 200)
        app.rpc(status=401)
        app = self.public.as_token(second["access_token"])
        app.rpc()
        self.public.as_token(second["refresh_token"]).rpc(status=401)
        self.assertEqual(token(grant_type="refresh_token", client_id=client,
                               refresh_token=first["refresh_token"])[0], 400)

        # The owner changes what it may read. It keeps its token, and cannot do this itself.
        change = "me/connections/" + shown["appId"]
        tasks = {"access": [{"type": "tupa.task", "mode": "read"}]}
        self.public.call("PUT", change, tasks, 401)
        app.call("PUT", change, tasks, (401, 403))
        self.issuer.call("PUT", change, {"access": []}, 400)
        self.issuer.call("PUT", change, {"access": [{"type": "tupa.task", "mode": "write"}]}, 400)
        self.issuer.call("PUT", "me/connections/ai-client.example", tasks, 404)
        self.issuer.call("PUT", change, tasks, 204)
        self.assertTrue(app.rpc("get_record", {"id": note["id"]})["result"]["isError"])
        self.assertFalse(app.rpc("get_record", {"id": task["id"]})["result"].get("isError"))

        # Replaying a code ends the connection that it created.
        code = approve()
        _, replayed = token(**code)
        self.assertEqual(token(**code)[0], 400)
        self.public.as_token(replayed["access_token"]).rpc(status=401)
        self.issuer.post("me/authorizations/revoke", {"appId": shown["appId"]}, 204)
        app.rpc(status=401)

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
