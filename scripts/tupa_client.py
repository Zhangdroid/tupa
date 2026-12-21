"""Small synchronous Tupa v1 client for Python 3.9+. Standard library only."""

import http.client
import json
import re
import secrets
import time
from urllib.parse import urlencode, urlsplit
from uuid import UUID


class TupaError(Exception):
    """Sanitized failure. A transport failure can leave a write unacknowledged."""

    def __init__(self, status, code):
        self.status = status
        super().__init__(code)


def new_id():
    """Generate a UUIDv7. Retain each operation ID until acknowledged."""
    value = bytearray((time.time_ns() // 1_000_000).to_bytes(6, "big") + secrets.token_bytes(10))
    value[6] = (value[6] & 0x0F) | 0x70
    value[8] = (value[8] & 0x3F) | 0x80
    return str(UUID(bytes=bytes(value)))


def _id(value):
    if not isinstance(value, str) or not re.fullmatch(
            r"[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", value):
        raise ValueError("invalid_id")
    return value


def _same_json(a, b):
    # JSON numbers can round-trip as either int or float. Booleans cannot.
    if type(a) in (int, float):
        return type(b) in (int, float) and a == b
    if type(a) is not type(b):
        return False
    if isinstance(a, dict):
        return a.keys() == b.keys() and all(_same_json(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return len(a) == len(b) and all(_same_json(x, y) for x, y in zip(a, b))
    return a == b


def _origin(value):
    try:
        url = urlsplit(value)
        local = url.scheme == "http" and url.hostname in ("127.0.0.1", "localhost", "::1")
        if (url.hostname and (local or url.scheme == "https") and url.username is None
                and url.password is None and not url.path and "?" not in value and "#" not in value
                and "\\" not in value and not any(c.isspace() or ord(c) < 32 for c in value)
                and url.port != 0):
            return url
    except (ValueError, TypeError, AttributeError):
        pass
    raise ValueError("invalid_origin")


class TupaClient:
    """Use a selected zone and the least powerful existing record credential."""

    def __init__(self, origin, token, zone_id, record_types):
        self._origin = _origin(origin)
        if not isinstance(token, str) or not re.fullmatch(r"[0-9a-f]{64}", token):
            raise ValueError("invalid_token")
        self._token = token
        self._zone = _id(zone_id)
        self._types = frozenset(record_types)
        if not self._types or not all(isinstance(kind, str) and re.fullmatch(
                r"[a-z][a-zA-Z0-9_-]*(\.[a-z][a-zA-Z0-9_-]*)+", kind) for kind in self._types):
            raise ValueError("invalid_types")

    def _request(self, method, path, data=None):
        url = self._origin
        driver = http.client.HTTPSConnection if url.scheme == "https" else http.client.HTTPConnection
        conn = driver(url.hostname, url.port, timeout=30)
        headers = {"Authorization": "Bearer " + self._token, "X-Zone-Id": self._zone,
                   "Accept": "application/json"}
        body = None
        if data is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(data, allow_nan=False).encode()
        try:
            conn.request(method, "/v1/records" + path, body, headers)
            response = conn.getresponse()
            if response.status not in (200, 201):
                raise TupaError(response.status, "request_failed")
            # A record is at most 128 KiB. Bound responses even from an unexpected host.
            limit = 16 * 1024 * 1024
            raw = response.read(limit + 1)
            if len(raw) > limit or response.headers.get_content_type() != "application/json":
                raise TupaError(0, "invalid_response")
            result = json.loads(raw)
            if not isinstance(result, dict):
                raise TupaError(0, "invalid_response")
            return result
        except (OSError, http.client.HTTPException, UnicodeError, ValueError, RecursionError):
            raise TupaError(0, "transport_or_response_error") from None
        finally:
            conn.close()

    def _record(self, record, expected_id=None, kind=None):
        if (not isinstance(record, dict) or record.get("zoneId") != self._zone
                or not isinstance(record.get("type"), str) or record["type"] not in self._types
                or (kind is not None and record["type"] != kind)
                or (expected_id is not None and record.get("id") != expected_id)
                or record.get("schemaVersion") != 1 or not isinstance(record.get("deleted"), bool)
                or not isinstance(record.get("updatedAt"), str)
                or not isinstance(record.get("payload"), dict)):
            raise TupaError(0, "invalid_record")
        _id(record.get("id"))
        return record

    def get(self, record_id):
        return self._record(self._request("GET", "/" + _id(record_id)), record_id)

    def page(self, kind, *, limit=30, offset=0):
        if kind not in self._types or type(limit) is not int or not 1 <= limit <= 100:
            raise ValueError("invalid_query")
        if type(offset) is not int or offset < 0:
            raise ValueError("invalid_offset")
        query = urlencode({"type": kind, "limit": limit, "offset": offset})
        page = self._request("GET", "?" + query)
        items, cursor = page.get("items"), page.get("next")
        if (not isinstance(items, list) or len(items) > limit or "next" not in page
                or (cursor is not None and (type(cursor) is not int or cursor <= offset))):
            raise TupaError(0, "invalid_page")
        return {"items": [self._record(item, kind=kind) for item in items], "next": cursor}

    def create(self, kind, payload, *, record_id, op):
        if kind not in self._types or not isinstance(payload, dict):
            raise ValueError("invalid_record")
        body = {"type": kind, "payload": payload, "id": _id(record_id), "op": _id(op)}
        result = self._record(self._request("POST", "", body), record_id, kind)
        if result["deleted"] or not _same_json(result["payload"], payload):
            raise TupaError(409, "operation_reused")
        return result

    def _revise(self, record, change, op, expected_op):
        self._record(record)
        body = {"op": _id(op), "expected": record["updatedAt"], **change}
        if expected_op is not None:
            body["expectedOp"] = _id(expected_op)
        result = self._request("PATCH", "/" + record["id"], body)
        return self._record(result, record["id"], record["type"])

    def update(self, record, patch, *, op, expected_op=None):
        if not isinstance(patch, dict) or not patch or record.get("deleted"):
            raise ValueError("invalid_patch")
        return self._revise(record, {"patch": patch}, op, expected_op)

    def delete(self, record, *, op, expected_op=None):
        return self._revise(record, {"deleted": True}, op, expected_op)
