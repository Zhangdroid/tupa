"""Exercise a local release through its CLI and HTTP interface using disposable data."""

import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "conformance/v1"))
sys.path.insert(0, str(ROOT / "scripts/verify"))
from pinned_host import build_pinned
import app_family
from wire import Client
from test_rehearsal import checkpoint, verify_checkpoint


PREVIOUS = "--previous" in sys.argv
if PREVIOUS:
    sys.argv.remove("--previous")


class Recovery(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="tupa-rehearsal-")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.backups = self.root / "backups"
        self.backups.mkdir()
        self.migrations = self.root / "server/storage/migrations"
        shutil.copytree(ROOT / "server/storage/migrations", self.migrations)
        self.key = secrets.token_hex(32)
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            self.port = probe.getsockname()[1]
        self.origin = f"http://127.0.0.1:{self.port}"
        self.env = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR", "LANG") if k in os.environ}

    @contextmanager
    def start(self, folder, *, previous=None, profile=None):
        env = dict(self.env, PORT=str(self.port), TUPA_DATA=str(folder),
                   TUPA_ORIGIN=self.origin, TUPA_BOOTSTRAP=self.key,
                   TUPA_BACKUP_DIR=str(self.backups), TUPA_AI="off")
        if profile:
            env.update(TUPA_AI="custom", TUPA_MODELS=json.dumps([profile]))
        child = subprocess.Popen(["node", (previous or ROOT) / "dist/server.mjs"], cwd=previous or self.root, env=env)
        try:
            for _ in range(150):
                if child.poll() is not None:
                    self.fail("Server exited during startup")
                try:
                    with socket.create_connection(("127.0.0.1", self.port), timeout=0.1):
                        break
                except OSError:
                    time.sleep(0.1)
            else:
                self.fail("Server startup timed out")
            yield Client(urlsplit(self.origin))
        finally:
            child.terminate()
            try:
                child.wait(timeout=20)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
                self.fail("Server did not stop cleanly")

    def cli(self, *args):
        subprocess.run(["node", ROOT / "scripts/ops/recovery.mjs", *args],
                       cwd=self.root, env=self.env, check=True, timeout=45)

    def test_local_capture_survives_restore(self):
        prompts = []
        fact = {"claim": "Prefers green tea", "quote": "green tea"}

        class Model(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                prompts.append(body["messages"][-1]["content"])
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.end_headers()
                self.wfile.write(json.dumps({"message": {"content": json.dumps(fact)},
                                             "done": True, "done_reason": "stop"}).encode() + b"\n")

        model = HTTPServer(("127.0.0.1", 0), Model)
        self.addCleanup(model.server_close)
        Thread(target=model.serve_forever, daemon=True).start()
        self.addCleanup(model.shutdown)
        binding = dict(id="test", protocol="ollama-chat", model="fixture",
                       endpoint=f"http://127.0.0.1:{model.server_port}/api/chat")
        profile = dict(binding, version=1, tasks=["chat"])
        data = self.root / "data"
        login = {"email": "capture@example.test", "password": secrets.token_hex(20)}
        with self.start(data, profile=profile) as public:
            pair = public.post("auth/register", dict(login, bootstrap=self.key), 201)
            user = public.as_token(pair["accessToken"])
            rule = user.post("me/memory-rules", dict(zoneId=pair["zoneId"], type="tupa.note",
                             model=binding, includeExisting=False, confirm=True))
            user.create("tupa.note", {"title": "Omitted", "content": "I like green tea."})
            query = {"ruleId": rule["id"]}
            for _ in range(100):
                page = user.post("me/personal-memories/query", query)
                if page["items"]:
                    break
                time.sleep(0.1)
            self.assertEqual(prompts, ["I like green tea."])
            self.assertEqual(page["items"][0]["claim"], fact["claim"])
            app = "example.garden"
            kind = app + ".entry"
            user.call("PUT", "me/apps/" + app, {"version": 2, "appId": app,
                      "types": {kind: {"memory": "reflection"}}})
            user.create(kind, {"reflection": "I grow green tea.", "content": "Not selected"})
            custom = dict(zoneId=pair["zoneId"], type=kind, model=binding,
                          includeExisting=True, confirm=True)
            user.post("me/memory-rules", dict(custom, field="content"), 409)
            selected = user.post("me/memory-rules", dict(custom, field="reflection"))
            garden = {"ruleId": selected["id"]}
            for _ in range(100):
                saved = user.post("me/personal-memories/query", garden)
                if saved["items"]:
                    break
                time.sleep(0.1)
            self.assertEqual(saved["items"][0]["field"], "reflection")
            self.assertEqual(prompts, ["I like green tea.", "I grow green tea."])
        self.cli("backup", data, self.root / "archive")
        self.cli("restore", self.root / "archive", self.root / "reopened")
        with self.start(self.root / "reopened") as public:
            owner = public.as_token(public.post("auth/login", login)["accessToken"])
            self.assertEqual(owner.post("me/personal-memories/query", query), page)
            self.assertEqual(owner.post("me/personal-memories/query", garden), saved)
            owner.delete("me/apps/" + app)
            self.assertEqual(owner.post("me/personal-memories/query", garden), {"items": []})
            self.assertEqual(owner.post("me/personal-memories/query", query), page)
            owner.delete("me/memory-rules/" + rule["id"])
            self.assertEqual(owner.post("me/personal-memories/query", query), {"items": []})

    def test_many_apps_after_restart(self):
        data = self.root / "family"
        login = dict(email="owner@example.test", password=secrets.token_hex(20))
        with self.start(data) as public:
            pair = public.post("auth/register", dict(login, bootstrap=self.key), 201)
            owner = public.as_token(pair["accessToken"])
            saved = app_family.populate(self, owner, pair["zoneId"])
        with self.start(data) as public:
            owner = public.as_token(public.post("auth/login", login)["accessToken"])
            app_family.verify(self, owner, saved)

    def test_generated_app_types(self):
        kit = self.root / "herbs"
        shared = kit / "shared"
        shared.mkdir(parents=True)
        (kit / "package.json").write_text(json.dumps({"tupa": {"path": "herbs"}}))
        entry, directory = "app.herbs.item", "app.herbs.list"
        command = ["node", ROOT / "scripts/tupa.mjs", "app", "test-types", kit]
        def check(types, status):
            (shared / "types.json").write_text(json.dumps(types))
            result = subprocess.run(command, cwd=self.root, env=self.env, capture_output=True,
                                    text=True, timeout=45)
            self.assertEqual(result.returncode, status, result.stderr)
            if not status:
                self.assertEqual(json.loads(result.stdout)["types"], len(types))
        check({"app.other.item": {}}, 1)
        check({entry: {"memory": "nested.secret"}}, 1)
        check({directory: {}, entry: {"title": "title", "memory": "reflection", "shares": ["title"],
               "fields": {"title": {"type": "text", "required": True}, "pots": {"type": "integer"}},
               "creates": {"directory": directory, "label": "Herbs", "fields": ["title", "pots"]}}}, 0)

    def test_portable_app_starter(self):
        kit = self.root / "library"
        cli = ["node", ROOT / "scripts/tupa.mjs", "app"]

        def command(status, *args):
            result = subprocess.run([*cli, *args], cwd=self.root, env=self.env,
                                    capture_output=True, text=True, timeout=15)
            self.assertEqual(result.returncode, status, result.stderr)
            self.assertNotIn(str(self.root), result.stdout + result.stderr)
            if not status:
                self.assertTrue(json.loads(result.stdout)["ok"])

        command(1, "init", kit, "tupa.notes", "tupa.note")
        command(1, "init", kit, "example.library", "another.domain")
        command(1, "init", kit, "example.library", "tupa.purchase")
        self.assertFalse(kit.exists())
        command(0, "init", kit, "example.library", "tupa.note", "tupa.book", "tupa.collection", "example.library.review")
        command(1, "init", kit, "example.library", "tupa.note")
        command(0, "check", kit)
        self.assertEqual(json.loads((kit / "manifest.json").read_text())["requests"], [])
        with self.start(self.root / "app-data"):
            subprocess.run([sys.executable, "-I", "-B", "test_app.py"], cwd=kit, check=True,
                           env=dict(self.env, TUPA_TEST_BOOTSTRAP=self.key,
                                    TUPA_TEST_URL=self.origin, TUPA_DISPOSABLE="1"), timeout=30)
        # A sandbox consumes only validated fixture data and uses this release's
        # templates. An untrusted project must not run code in the operator host.
        marker = self.root / "unexpected-script"
        poison = f"from pathlib import Path; Path({str(marker)!r}).touch(); raise RuntimeError"
        for name in ("test_app.py", "tupa_client.py", "wire.py"):
            (kit / name).write_text(poison)
        (kit / ".env").write_text("TUPA_EXTENSION=./untrusted.js")
        self.env.update(TUPA_TEST_URL="https://example.invalid", TUPA_EXTENSION="untrusted.js",
                        TUPA_DATA=str(self.root / "unexpected-data"))
        command(0, "sandbox", kit)
        command(0, "sandbox", kit)
        command(1, "sandbox", kit, "https://example.invalid")
        self.assertFalse(marker.exists())
        self.assertFalse((self.root / "unexpected-data").exists())
        self.assertEqual((kit / "test_app.py").read_text(), poison)
        (kit / "examples.json").write_text("{}")
        command(1, "check", kit)
        command(1, "sandbox", kit)

    def test_file_connectors(self):
        with self.start(self.root / "server-data") as public:
            check = subprocess.run(["node", ROOT / "scripts/tupa.mjs", "doctor", "--origin", self.origin],
                                   cwd=self.root, env=self.env, capture_output=True, check=True, timeout=15)
            self.assertEqual(json.loads(check.stdout)["checks"][0]["protocol"], 1)
            login = {"email": "reader@example.test", "password": secrets.token_hex(24)}
            pair = public.post("auth/register", {**login, "bootstrap": self.key}, 201)
            api = public.as_token(pair["accessToken"])
            env = dict(self.env, TUPA_ORIGIN=self.origin, TUPA_CONNECTOR_ACCOUNT=api.get("me")["id"],
                       TUPA_CONNECTOR_TOKEN=pair["accessToken"], TUPA_CONNECTOR_ZONE=pair["zoneId"],
                       TUPA_CONNECTOR_SOURCE="fixture", TUPA_CONNECTOR_STATE=str(self.root))

            def run(kind, source, code=0):
                result = subprocess.run(["node", ROOT / "scripts/tupa.mjs", "connect", kind, source],
                                        cwd=self.root, env=env, capture_output=True, text=True, timeout=30)
                self.assertEqual(result.returncode, code, result.stderr)
                self.assertNotIn("Private", result.stdout + result.stderr)
                self.assertNotIn(pair["accessToken"], result.stdout + result.stderr)
                return json.loads(result.stdout) if code != 1 else None

            notes = self.root / "notes"
            notes.mkdir()
            note = notes / "example.md"
            note.write_text("# Private\n旅程", encoding="utf8")
            (notes / ".hidden.md").write_text("Hidden")
            self.assertEqual(run("markdown", notes)["created"], 1)
            self.assertEqual(run("markdown", notes)["unchanged"], 1)
            note.write_text("# Private\nNew")
            self.assertEqual(run("markdown", notes)["updated"], 1)
            current = api.get("records?type=tupa.note")["items"]
            self.assertEqual(len(current), 1)
            self.assertEqual(current[0]["payload"]["content"], "# Private\nNew")
            if os.name != "nt":
                link = notes / "other.md"
                link.symlink_to(note)
                run("markdown", notes, 1)
                link.unlink()
            env["TUPA_CONNECTOR_MAX_WRITES"] = "1"
            (notes / "first.md").write_text("# Private first")
            (notes / "second.md").write_text("# Private second")
            self.assertTrue(run("markdown", notes)["more"])
            self.assertEqual(run("markdown", notes)["created"], 1)
            self.assertEqual(run("markdown", notes)["unchanged"], 3)
            env.pop("TUPA_CONNECTOR_MAX_WRITES")
            process = subprocess.Popen(["node", ROOT / "dist/connect.mjs", "markdown", notes, "--watch", "300"],
                                       cwd=self.root, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            try:
                from concurrent.futures import ThreadPoolExecutor
                with ThreadPoolExecutor(1) as pool:
                    try:
                        line = pool.submit(process.stdout.readline).result(timeout=15)
                        self.assertEqual(json.loads(line)["unchanged"], 3)
                        run("markdown", notes, 1)
                    finally:
                        process.terminate()
            finally:
                process.communicate(timeout=10)
            self.assertEqual(run("markdown", notes)["unchanged"], 3)
            email = self.root / "letter.eml"
            raw = "From: me@example.test\nMessage-ID: <sample@example.test>\nSubject: Private\n\n"
            email.write_text(raw + "Body")
            self.assertEqual(run("eml", email)["created"], 1)
            email.write_text(raw + "Altered")
            self.assertEqual(run("eml", email, 2)["conflicts"], 1)
            self.assertEqual(api.get("records?type=tupa.email")["items"][0]["payload"]["body"].rstrip("\r\n"), "Body")
            card = self.root / "one.vcf"
            card.write_text("BEGIN:VCARD\nUID:1\nFN:Private\nEND:VCARD")
            self.assertEqual(run("vcard", card)["created"], 1)
            calendar = self.root / "one.ics"
            calendar.write_text("BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nSUMMARY:Private\n"
                                "DTSTART:20261221T120000Z\nEND:VEVENT\nEND:VCALENDAR")
            self.assertEqual(run("ics", calendar)["created"], 1)

    @unittest.skipUnless(PREVIOUS, "Pass --previous in a full checkout to build the pinned release")
    def test_previous_release_with_queued_edits(self):
        old = build_pinned(self.root, "recovery")
        data = self.root / "before"
        login = {"email": "upgrade@example.test", "password": secrets.token_hex(24)}
        with self.start(data, previous=old) as public:
            pair = public.post("auth/register", {**login, "bootstrap": self.key}, 201)
            api = public.as_token(pair["accessToken"])
            places = [api.create("tupa.place", {"name": name}) for name in ("Kyoto", "KYOTO")]
            task = api.create("tupa.task", {"title": "Pack", "done": False, "custom": [1, "茶"]})
            route = "records/" + task["id"]
            applied = {"operations": [{"op": "01900000-0000-7000-8000-000000000001",
                                       "id": task["id"], "patch": {"title": "Pack warm clothes"}}]}
            queued = {"operations": [{"op": "01900000-0000-7000-8000-000000000002",
                                      "id": task["id"], "patch": {"done": True}}]}
            ack = api.post("sync", applied)
            cursor = api.get("sync")["cursor"]
            stale = {"patch": {"title": "Stale"}, "expected": task["updatedAt"]}
        self.assertEqual(list(self.backups.iterdir()), [])
        with self.start(data):
            session, = api.get("me/sessions")["items"]
            self.assertTrue(session["current"])
            match, = api.post("entities/duplicates/preview", {"type": "tupa.place"})["items"]
            self.assertEqual({match["id"], match["otherId"]}, {p["id"] for p in places})
            self.assertEqual(api.post("sync", applied), ack)
            api.call("PATCH", route, stale, 409)
            result = api.post("sync", queued)
        with self.start(data):
            self.assertEqual(api.post("sync", queued), result)
            change, = api.get("sync?cursor=" + str(cursor))["items"]
            self.assertEqual(change["record"]["payload"],
                             {"title": "Pack warm clothes", "done": True, "custom": [1, "茶"]})
        archive, = self.backups.iterdir()
        self.cli("restore", archive, self.root / "rollback")
        with self.start(self.root / "rollback", previous=old):
            self.assertFalse(api.get(route)["payload"]["done"])
            self.assertEqual(api.post("sync", applied), ack)
            self.assertEqual(api.get("sync")["cursor"], cursor)

    def test_recover_before_upgrade(self):
        login = {"email": "owner@example.test", "password": secrets.token_hex(24)}
        original = self.root / "original"
        data = os.urandom(15004)
        digest = hashlib.sha256(data).hexdigest()
        with self.start(original) as public:
            pair = public.post("auth/register", {**login, "bootstrap": self.key}, 201)
            api = public.as_token(pair["accessToken"])
            api.call("PUT", "assets/" + digest, data, 201)
            doc = api.create("tupa.file", {"title": "Rehearsal771", "assetId": digest})
            zone = api.post("zones", {"name": "Restore checks"}, 201)["id"]
            saved = checkpoint(api.in_zone(zone))
            account = api.get("me")["id"]
            feed = api.get("sync")
        self.assertEqual(list(self.backups.iterdir()), [])

        # Simulate a new release only in the temporary copy. A write after
        # upgrade distinguishes the pre-migration snapshot from the live data.
        probe = self.migrations / "9999_rehearsal.sql"
        probe.write_text("CREATE TABLE deployment_probe(id INTEGER);", encoding="utf8")
        record = "records/" + doc["id"]
        with self.start(original):
            self.assertEqual(api.get(record), doc)
            api.delete(record, 200)
        probe.unlink()
        archive, = self.backups.iterdir()
        self.cli("verify", archive)
        result = subprocess.run(["node", ROOT / "scripts/tupa.mjs", "rehearse", "--archive", archive],
                                env=self.env, capture_output=True, text=True, timeout=45, check=True)
        self.assertTrue(json.loads(result.stdout)["ok"])
        self.cli("restore", archive, self.root / "restored")
        self.cli("upgrade", self.root / "restored", self.root / "candidate")

        with self.start(self.root / "candidate") as public:
            api = public.as_token(public.post("auth/login", login)["accessToken"])
            self.assertEqual(api.get("me")["id"], account)
            verify_checkpoint(self, api.in_zone(zone), saved)
            self.assertEqual(api.get(record), doc)
            self.assertEqual(api.get("assets/" + digest), data)
            self.assertEqual(api.get("search?q=Rehearsal771")["items"], [doc])
            self.assertEqual(api.get(record + "/history")["items"][0]["record"], doc)
            self.assertEqual(api.get("sync"), feed)
            newer = api.create("tupa.note", {"title": "After restore", "content": "Writable"})
            changes = api.get("sync?cursor=" + str(feed["cursor"]))["items"]
            self.assertEqual([item["record"] for item in changes], [newer])


if __name__ == "__main__":
    unittest.main()
