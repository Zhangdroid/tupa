"""Exercise a local release through its CLI and HTTP interface using disposable data."""

import hashlib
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
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "conformance/v1"))
from wire import Client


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
    def start(self, folder):
        env = dict(self.env, PORT=str(self.port), TUPA_DATA=str(folder),
                   TUPA_ORIGIN=self.origin, TUPA_BOOTSTRAP=self.key,
                   TUPA_BACKUP_DIR=str(self.backups), TUPA_AI="off")
        child = subprocess.Popen(["node", ROOT / "dist/server.mjs"], cwd=self.root, env=env)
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
        subprocess.run(["node", ROOT / "scripts/recovery.mjs", *args],
                       cwd=self.root, env=self.env, check=True, timeout=45)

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
        self.cli("restore", archive, self.root / "restored")
        self.cli("upgrade", self.root / "restored", self.root / "candidate")

        with self.start(self.root / "candidate") as public:
            api = public.as_token(public.post("auth/login", login)["accessToken"])
            self.assertEqual(api.get("me")["id"], account)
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
