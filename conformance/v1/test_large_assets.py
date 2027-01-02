"""Exercise both the optional streaming contract and the portable fallback."""

import hashlib
import http.client
import json

from wire import Case


PART = 4 * 1024 * 1024
DIRECT = 32 * 1024 * 1024


class LargeAssets(Case):
    def request(self, method, path, body=None, extra=None, token=True):
        host = self.api.origin
        transport = http.client.HTTPSConnection if host.scheme == "https" else http.client.HTTPConnection
        conn = transport(host.hostname, host.port, timeout=60)
        headers = {"X-Zone-Id": self.zone, **(extra or {})}
        if token:
            headers["Authorization"] = "Bearer " + self.api.token
        try:
            conn.request(method, "/v1/assets/" + path, body=body, headers=headers)
            result = conn.getresponse()
            data = result.read(PART + 1)
            self.assertLessEqual(len(data), PART)
            return result.status, result.headers, data
        finally:
            conn.close()

    def test_storage_capabilities_part_integrity_and_restart(self):
        caps = self.api.get("assets/capabilities")
        self.assertEqual(caps["partSize"], PART)
        self.assertEqual(caps["directMaxBytes"], DIRECT)
        self.assertGreaterEqual(caps["multipartMaxBytes"], DIRECT)
        content = b"small"
        digest = hashlib.sha256(content).hexdigest()
        spec = {"hash": digest, "size": len(content)}
        upload = self.api.post("assets/uploads", spec, 201)
        path = "uploads/" + upload["id"]
        status, _, _ = self.request("PUT", path + "/parts/1", content, {"X-Part-SHA256": "0" * 64})
        self.assertEqual(status, 422)
        self.assertEqual(self.api.get("assets/" + path)["parts"], [])
        self.api.delete("assets/" + path)
        self.api.call("PUT", "assets/" + digest, content, 201)
        status, headers, body = self.request("GET", digest, extra={"Range": "bytes=1-3"})
        if caps["range"]:
            self.assertEqual((status, headers["Content-Range"], body), (206, "bytes 1-3/5", b"mal"))
            self.assertEqual(self.request("GET", digest, extra={"Range": "bytes=9-"})[0], 416)
        else:
            self.assertEqual(status, 501)
        self.assertEqual(self.request("GET", digest, extra={"Range": "bytes=-2"}, token=False)[0], 401)

    def test_multipart_above_direct_limit_or_explicit_rejection(self):
        caps = self.api.get("assets/capabilities")
        block = b"x" * PART
        total = hashlib.sha256()
        for _ in range(8):
            total.update(block)
        total.update(b"end")
        spec = {"hash": total.hexdigest(), "size": DIRECT + 3}
        if caps["multipartMaxBytes"] < spec["size"]:
            self.assertFalse(caps["streaming"])
            self.api.post("assets/uploads", spec, 413)
            return
        self.assertTrue(caps["streaming"])
        upload = self.api.post("assets/uploads", spec, 201)
        path = "assets/uploads/" + upload["id"]
        self.api.call("PUT", path + "/parts/9", b"end")
        retry = self.api.post("assets/uploads", spec, 201)
        self.assertEqual((retry["id"], retry["parts"]), (upload["id"], [9]))
        for part in range(1, 9):
            receipt = self.api.call("PUT", path + "/parts/" + str(part), block)
            self.assertEqual(receipt["hash"], hashlib.sha256(block).hexdigest())
        self.assertEqual(self.api.post(path + "/complete", {}), spec)
        self.assertTrue(self.api.post("assets/uploads", spec)["complete"])
        status, headers, data = self.request("GET", spec["hash"], extra={"Range": "bytes=-4"})
        self.assertEqual((status, data), (206, b"xend"))
        self.assertEqual(headers["Content-Length"], "4")
        self.api.delete("assets/" + spec["hash"])

    def test_repeat_completion_and_seek_across_block_boundary(self):
        size = 16 * PART + 1
        if self.api.get("assets/capabilities")["multipartMaxBytes"] < size:
            return
        block = b"v" * PART
        total = hashlib.sha256()
        for _ in range(16):
            total.update(block)
        total.update(b"!")
        spec = {"hash": total.hexdigest(), "size": size}
        path = "uploads/" + self.api.post("assets/uploads", spec, 201)["id"]
        for part in range(1, 18):
            self.api.call("PUT", f"assets/{path}/parts/{part}", block if part <= 16 else b"!")
        received = 0
        while True:
            status, _, data = self.request("POST", path + "/complete", b"{}", {"Content-Type": "application/json"})
            if status == 200:
                self.assertEqual(json.loads(data), spec)
                break
            self.assertEqual(status, 202)
            progress = json.loads(data)["received"]
            self.assertIs(type(progress), int)
            self.assertLess(received, progress)
            self.assertLess(progress, 17)
            received = progress
            self.assertEqual(self.request("GET", spec["hash"], extra={"Range": "bytes=-2"})[0], 404)
            retry = self.api.post("assets/uploads", spec, 201)
            self.assertEqual("uploads/" + retry["id"], path)
            self.assertEqual(sorted(retry["parts"]), list(range(1, 18)))
        status, headers, data = self.request("GET", spec["hash"], extra={"Range": "bytes=-2"})
        self.assertEqual((status, headers["Content-Range"], data), (206, f"bytes {size-2}-{size-1}/{size}", b"v!"))
        self.api.delete("assets/" + spec["hash"])
