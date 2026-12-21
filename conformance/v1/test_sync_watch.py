"""A watch is a one-bit wake-up. The durable sync feed remains authoritative."""

import time
from concurrent.futures import ThreadPoolExecutor

from wire import Case


def watch(cursor=0, wait_ms=0):
    return f"sync/watch?cursor={cursor}&waitMs={wait_ms}"


class SyncWatch(Case):
    def test_timeout_scope_and_reconnect(self):
        self.owner.create("tupa.note", {"title": "Outside", "content": "Other zone"})
        self.assertEqual(self.api.get(watch()), {"changed": False})
        started = time.monotonic()
        self.assertEqual(self.api.get(watch(wait_ms=120)), {"changed": False})
        self.assertGreaterEqual(time.monotonic() - started, 0.08)
        note = self.note()
        for _ in range(2):
            self.assertEqual(self.api.get(watch()), {"changed": True})
        feed = self.api.get("sync")
        self.assertEqual([row["record"] for row in feed["items"]], [note])
        self.assertEqual(self.api.get(watch(feed["cursor"])), {"changed": False})
        self.api.delete("records/" + note["id"], 200)
        self.assertEqual(self.api.get(watch(feed["cursor"])), {"changed": True})
        self.assertTrue(self.api.get("sync?cursor=" + str(feed["cursor"]))["items"][0]["record"]["deleted"])

    def test_two_subscribers_get_only_their_zone_hint(self):
        with ThreadPoolExecutor(max_workers=2) as pool:
            pending = [pool.submit(self.api.get, watch(wait_ms=5000)) for _ in range(2)]
            time.sleep(0.12)
            self.owner.create("tupa.note", {"title": "Outside", "content": "Other zone"})
            time.sleep(0.05)
            self.assertFalse(any(task.done() for task in pending))
            self.note(content="Never send this text in a watch")
            for task in pending:
                self.assertEqual(task.result(timeout=4), {"changed": True})

    def test_scope_validation_and_read_token_revocation(self):
        self.public.get(watch(), 401)
        self.other.in_zone(self.zone).get(watch(), 404)
        for query in ("waitMs=25001", "waitMs=-1", "cursor=0.5", "cursor=1&cursor=2",
                      "limit=1", "cursor=9007199254740992", "cursor=1e3"):
            self.api.get("sync/watch?" + query, 400)
        grant = self.owner.post("me/tokens", {"scope": "read", "zoneId": self.zone}, 201)
        reader = self.public.as_token(grant["token"])
        reader.in_zone(self.personal).get(watch(), 403)
        self.assertEqual(reader.get(watch()), {"changed": False})
        with ThreadPoolExecutor(max_workers=1) as pool:
            pending = pool.submit(reader.get, watch(wait_ms=1500), 401)
            time.sleep(0.1)
            self.owner.delete("me/tokens/" + grant["id"])
            self.note()
            pending.result()
        reader.get(watch(), 401)

    def test_guest_revocation_during_wait(self):
        invitation = self.owner.post("shares", {"zoneId": self.zone, "temporary": True,
                                                "label": "Visitor"}, 201)
        claim = self.public.post("shares/claim", {"invitation": invitation["invitation"],
                                                  "name": "Guest"}, 201)
        guest = self.public.as_token(claim["accessToken"])
        guest.get(watch(), 403)
        guest.in_zone(self.personal).get(watch(), 403)
        guest = guest.in_zone(self.zone)
        self.assertEqual(guest.get(watch()), {"changed": False})
        self.note()
        self.assertEqual(guest.get(watch()), {"changed": True})
        cursor = guest.get("sync")["cursor"]
        with ThreadPoolExecutor(max_workers=1) as pool:
            # Leave time for the revocation to arrive on a slow host. A host may
            # correctly answer 200 if the wait ends before it is told.
            pending = pool.submit(guest.get, watch(cursor, 2000), 403)
            time.sleep(0.1)
            self.owner.delete("shares/" + invitation["id"])
            pending.result()
