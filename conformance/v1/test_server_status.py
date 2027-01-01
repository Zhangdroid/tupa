"""The administrator sees how the server is doing: space, storage and services, but nothing kept."""

import hashlib
import secrets

from wire import Case


class ServerStatus(Case):
    def test_it_counts_what_is_stored(self):
        before = self.owner.get("me/server")
        data = secrets.token_bytes(64)
        name = hashlib.sha256(data).hexdigest()
        self.api.call("PUT", "assets/" + name, data, (200, 201))
        after = self.owner.get("me/server")
        self.assertEqual(set(after), {"version", "place", "issues", "records", "files", "disk",
                                      "account", "services"})
        self.assertGreaterEqual(after["files"]["bytes"], before["files"]["bytes"] + 64)
        self.assertGreaterEqual(after["account"]["used"], before["account"]["used"] + 64)
        self.assertEqual(after["files"]["state"], "ok")
        if after["records"]["bytes"] is not None:
            self.assertGreater(after["records"]["bytes"], 0)
        self.assertNotIn("files_unavailable", after["issues"])
        self.assertNotIn(name, str(after))

    def test_only_for_the_administrator_signed_in_with_an_account(self):
        self.public.get("me/server", 401)
        self.other.get("me/server", 403)

    def test_backup_plan_is_private_and_cannot_choose_paths(self):
        for actor, status in [(self.public, 401), (self.other, 403)]:
            actor.get("me/server/backups", status)
            actor.post("me/server/backups", {"action": "backup", "revision": 0}, status)
        report = self.owner.get("me/server/backups")
        self.assertEqual(set(report), {"version", "mode", "revision", "targets", "lastPoll"})
        self.assertEqual(report["version"], 1)
        self.assertIn(report["mode"], ("unsupported", "unconfigured"))
        self.assertEqual(report["targets"], [])
        self.owner.post("me/server/backups", {"action": "backup", "revision": 0, "path": "private"}, 400)
        self.owner.post("me/server/backups", {"action": "backup", "revision": 0}, 409)

    def test_recovery_and_storage_checks_require_an_admin(self):
        for actor, status in [(self.public, 401), (self.other, 403)]:
            actor.get("me/server/recovery", status)
            actor.post("me/server/check", {}, status)
        jobs = self.owner.get("me/server/recovery")
        self.assertEqual(set(jobs), {"backup", "drill"})
        for job in jobs.values():
            self.assertEqual(set(job), {"state", "success"})
        report = self.owner.post("me/server/check", {})
        self.assertEqual(set(report), {"checkedAt", "database", "storage", "sampled", "failed", "services"})
        self.assertTrue(report["database"])
        self.assertTrue(report["storage"])
        self.assertLessEqual(report["sampled"], 8)
        self.assertEqual(report["failed"], 0)
