"""Only public wire formats belong here. Never import the implementation or its SDK."""

import http.client
import json
import os
import secrets
import time
import unittest
from urllib.parse import urlsplit


class Client:
    def __init__(self, origin, token=None, zone=None):
        self.origin = origin
        self.token = token
        self.zone = zone

    def in_zone(self, zone):
        return Client(self.origin, self.token, zone)

    def as_token(self, token):
        return Client(self.origin, token)

    def call(self, method, path, body=None, status=200):
        route = path if path.startswith("/") else "/v1/" + path
        headers = {"Accept": "application/json, text/event-stream"}
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        if self.zone:
            headers["X-Zone-Id"] = self.zone
        if isinstance(body, bytes):
            headers["Content-Type"] = "application/octet-stream"
        elif body is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(body).encode()
        connection = (http.client.HTTPSConnection if self.origin.scheme == "https"
                      else http.client.HTTPConnection)
        conn = connection(self.origin.hostname, self.origin.port, timeout=30)
        try:
            conn.request(method, route, body=body, headers=headers)
            res = conn.getresponse()
            raw = res.read()
            # Report neither response bodies nor paths containing bearer secrets.
            allowed = status if isinstance(status, tuple) else (status,)
            if res.status not in allowed:
                endpoint = route.split("?")[0].split("/")[:3]
                if endpoint[1] == "download":
                    endpoint = endpoint[:2]
                raise AssertionError(f"{method} {'/'.join(endpoint)} expected {status}, got {res.status}")
            if status == 204:
                if raw:
                    raise AssertionError("Unexpected response body")
                return None
            kind = res.headers.get_content_type()
            if kind == "text/event-stream":
                events = raw.decode().replace("\r\n", "\n").split("\n\n")
                for event in events:
                    data = "\n".join(s[5:].lstrip() for s in event.splitlines() if s.startswith("data:"))
                    if data:
                        message = json.loads(data)
                        if message.get("id") == 1:
                            return message
                raise AssertionError("Missing JSON-RPC response")
            if kind == "application/json":
                return json.loads(raw)
            return raw
        finally:
            conn.close()

    def get(self, path, status=200):
        return self.call("GET", path, status=status)

    def post(self, path, body, status=200):
        return self.call("POST", path, body, status)

    def delete(self, path, status=204):
        return self.call("DELETE", path, status=status)

    def rpc(self, name=None, args=None, status=200):
        return self.post("/mcp", {
            "jsonrpc": "2.0", "id": 1,
            "method": "tools/call" if name else "tools/list",
            "params": {"name": name, "arguments": args or {}} if name else {},
        }, status)

    def create(self, kind, payload, status=201, **options):
        return self.post("records", {"type": kind, "payload": payload, **options}, status)

    def settle(self):
        # Hosts may index automatically, on a schedule, or on explicit requests.
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            state = self.get("memory/status")
            if state["failed"]:
                raise AssertionError("Indexing failed")
            if state["pending"] == 0:
                return state
            self.post("memory/process", {"limit": 10})
            time.sleep(0.03)
        raise AssertionError("Index did not catch up")


class Case(unittest.TestCase):
    scale = 0
    metrics = {}

    @classmethod
    def provision(cls):
        target = urlsplit(os.environ.get("TUPA_TEST_URL", ""))
        key = os.environ.get("TUPA_TEST_BOOTSTRAP")
        if os.environ.get("TUPA_DISPOSABLE") != "1" or not key:
            raise SystemExit("Requires TUPA_DISPOSABLE=1 and a fresh TUPA_TEST_BOOTSTRAP")
        if (not target.hostname or target.username is not None or target.password is not None
                or target.query or target.fragment or target.path not in ("", "/")
                or not (target.scheme == "https" or (target.scheme == "http"
                        and target.hostname in ("localhost", "127.0.0.1", "::1")))):
            raise SystemExit("Set TUPA_TEST_URL to a disposable HTTPS or loopback HTTP origin")
        cls.public = Client(target)
        cls.login = {"email": "owner@example.test", "password": secrets.token_hex(24)}
        pair = cls.public.post("auth/register", {**cls.login, "bootstrap": key}, 201)
        cls.owner = cls.public.as_token(pair["accessToken"])
        cls.personal = pair["zoneId"]
        email = "other@example.test"
        invite = cls.owner.post("auth/invites", {"email": email}, 201)
        second = cls.public.post("auth/register", {
            "email": email, "password": secrets.token_hex(24), "invite": invite["token"],
        }, 201)
        cls.other = cls.public.as_token(second["accessToken"])

    def setUp(self):
        self.zone = self.owner.post("zones", {"name": self.id()}, 201)["id"]
        self.api = self.owner.in_zone(self.zone)

    def note(self, title="Example", content="Entry"):
        return self.api.create("tupa.note", {"title": title, "content": content})
