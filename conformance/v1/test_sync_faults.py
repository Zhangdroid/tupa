"""Replica-independent failure and contention scenarios over the public wire."""

import http.client
import json
from concurrent.futures import ThreadPoolExecutor

from wire import Case


def uid(index):
    return f"01905000-0010-7000-8000-{index:012x}"


def edit(device, number):
    operation = {"id": uid(number), "op": uid(device * 100 + number),
                 "clock": f"1718712000000-{device:06d}-{uid(900 + device)}"}
    if not device:
        return {**operation, "type": "tupa.task", "patch": {"title": "Draft", "optional": 1}}
    return {**operation, "patch": {"title": f"Device {device}", f"d{device}": number},
            "deleted": number % 2 == 1 if device == 3 else False,
            "unset": ["optional"] if device == 2 else []}


class SyncFaults(Case):
    def test_history_checkpoint_is_bound_to_zone_and_position(self):
        self.api.create("tupa.task", {"title": "First"})
        original = self.api.get("sync?checkpoint=1")
        mark = original["checkpoint"]
        self.assertRegex(mark, r"^[0-9a-f]{32}$")
        self.assertNotIn("checkpoint", self.api.get("sync"))
        cursor = str(original["cursor"])
        proof = "sync?cursor=" + cursor + "&checkpoint=" + cursor + "."
        self.assertEqual(self.api.get(proof + mark)["checkpoint"], mark)
        wrong = ("0" if mark[0] != "0" else "1") + mark[1:]
        failed = self.api.get(proof + wrong, 409)
        self.assertEqual(failed["error"], "history_changed")
        operations = [edit(0, 41)]
        rejected = self.api.post("sync", {"operations": operations, "checkpoint": cursor + "." + wrong}, 409)
        self.assertEqual(rejected["error"], "history_changed")
        self.assertEqual(self.api.get(proof + mark)["items"], [])
        other = self.owner.post("zones", {"name": "Another"}, 201)["id"]
        self.owner.in_zone(other).get(proof + mark, 409)
        self.api.post("sync", {"operations": operations, "checkpoint": cursor + "." + mark})
        advanced = self.api.get(proof + mark)
        self.assertNotEqual(advanced["checkpoint"], mark)
        replay = self.api.get("sync?limit=1&checkpoint=" + str(advanced["cursor"]) + "." + advanced["checkpoint"])
        self.assertEqual(replay["cursor"], original["cursor"])
        self.assertEqual(replay["checkpoint"], advanced["checkpoint"])
        directory = self.owner.get("me/records?type=tupa.task&shared=1")
        self.assertEqual(directory["checkpoints"][self.zone], advanced["checkpoint"])
        self.assertNotIn(self.zone, self.other.get("me/records?type=tupa.task&shared=1")["checkpoints"])

    def test_discarded_response_and_late_replay(self):
        # Wait for HTTP headers, then close without consuming a single receipt.
        # Success is established by a subsequent independent feed read.
        origin = self.api.origin
        transport = http.client.HTTPSConnection if origin.scheme == "https" else http.client.HTTPConnection
        batch = {"operations": [edit(0, i) for i in range(1, 11)]}
        conn = transport(origin.hostname, origin.port, timeout=30)
        try:
            conn.request("POST", "/v1/sync", json.dumps(batch), {
                "Authorization": "Bearer " + self.api.token, "X-Zone-Id": self.zone,
                "Content-Type": "application/json",
            })
            response = conn.getresponse()
            self.assertEqual(response.status, 200)
            response.close()
        finally:
            conn.close()
        first = self.api.get("sync")
        self.assertEqual(len(first["items"]), 10)
        latest = self.api.post("sync", {"operations": [edit(3, i) for i in range(1, 11)]})
        replay = self.api.post("sync", batch)
        self.assertEqual(replay["items"], [item["record"] for item in first["items"]])
        tail = self.api.get("sync?cursor=" + str(first["cursor"]))
        self.assertEqual([row["record"] for row in tail["items"]], latest["items"])
        self.assertEqual(self.api.get("records/" + uid(1)), latest["items"][0])
        self.assertTrue(latest["items"][0]["deleted"])

    def test_parallel_devices_replay_and_converge(self):
        self.api.post("sync", {"operations": [edit(0, i) for i in range(1, 9)]})

        def reconnect(device):
            batch = {"operations": [edit(device, i) for i in range(1, 9)]}
            for _ in range(5):
                result = self.api.post("sync", batch, (200, 409))
                if result.get("error") == "retry_write":
                    continue
                self.assertIn("items", result)
                self.assertEqual(self.api.post("sync", batch), result)
                return
            self.fail("Concurrent updates exhausted the retry budget")

        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(reconnect, (1, 2, 3)))
        cursor = 0
        last = {}
        count = 0
        for _ in range(12):
            page = self.api.get(f"sync?cursor={cursor}&limit=3")
            self.assertEqual(page["zoneId"], self.zone)
            self.assertLessEqual(len(page["items"]), 3)
            for row in page["items"]:
                self.assertGreater(row["seq"], cursor)
                cursor = row["seq"]
                last[row["record"]["id"]] = row["record"]
                count += 1
            self.assertEqual(page["cursor"], cursor)
            if not page["hasMore"]:
                break
        self.assertEqual(count, 32)
        self.assertEqual(self.api.get(f"sync?cursor={cursor}")["items"], [])
        for number in range(1, 9):
            record = last[uid(number)]
            self.assertEqual(record["payload"], {"title": "Device 3", "d1": number,
                                                 "d2": number, "d3": number})
            self.assertEqual(record["deleted"], number % 2 == 1)
            self.assertEqual(record["clocks"]["p:optional"], edit(2, number)["clock"])
            self.assertEqual(record["updatedAt"], edit(3, number)["clock"])

    def test_partial_failure_isolated_from_another_queue(self):
        batch = [edit(0, i) for i in range(1, 11)]
        wrong = {**batch[4], "type": "tupa.note"}
        error = self.api.post("sync", {"operations": [*batch[:4], wrong, *batch[5:]]}, 400)
        self.assertEqual(error, {"failedIndex": 4, "error": "invalid_request"})
        before = self.api.get("sync")
        self.assertEqual(len(before["items"]), 4)
        self.api.post("sync", {"operations": batch[5:]})
        self.api.get("records/" + uid(5), 404)
        self.api.post("sync", {"operations": batch})
        result = self.api.get("sync")
        self.assertEqual(result["items"][:4], before["items"])
        self.assertEqual(len(result["items"]), 10)
        self.assertEqual({row["record"]["id"] for row in result["items"]}, {op["id"] for op in batch})

    def test_seeded_delays_and_replays(self):
        from sync_scenario import simulate
        report = simulate(self.api, seed=1729, rounds=12)
        self.assertEqual(report["events"], 104)
        self.assertEqual(report["partialFailures"], 3)
        self.assertEqual(report["traceSha256"],
                         "ae065397f5f92e7eadeea12ba264970a9e3ea7c72e3f6f3b4761c9746f141c5f")
