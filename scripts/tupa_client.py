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

    def __init__(self, status, code, failed_index=None):
        self.failed_index = failed_index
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


def _kind(value):
    return isinstance(value, str) and len(value) <= 128 and re.fullmatch(
        r"[a-z][a-zA-Z0-9_-]*(\.[a-z][a-zA-Z0-9_-]*)+", value) is not None


def _number(value):
    return type(value) is int and 0 <= value <= 9007199254740991


def _clock(value):
    return isinstance(value, str) and re.fullmatch(
        r"[0-9]{13}-[0-9]{6}-[a-f0-9-]{36}", value) is not None


def _operation(item, types):
    allowed = {"id", "op", "type", "schemaVersion", "source", "patch", "unset",
               "deleted", "clock", "expected", "expectedOp"}
    if (not isinstance(item, dict) or set(item) - allowed
            or not isinstance(item.get("type"), str) or item["type"] not in types):
        raise ValueError("invalid_operation")
    _id(item.get("op"))
    _id(item.get("id"))
    patch, unset = item.get("patch", {}), item.get("unset", [])
    if (type(item.get("schemaVersion", 1)) is not int or item.get("schemaVersion", 1) != 1
            or not isinstance(patch, dict) or len(patch) > 256
            or not isinstance(unset, list) or len(unset) > 128
            or not all(isinstance(key, str) and 1 <= len(key) <= 128 for key in [*patch, *unset])
            or set(patch).intersection(unset) or len(set(unset)) != len(unset)
            or ("deleted" in item and type(item["deleted"]) is not bool)
            or any(not _clock(item[key]) for key in ("clock", "expected") if key in item)
            or ("expectedOp" in item and "expected" not in item)):
        raise ValueError("invalid_operation")
    if "expectedOp" in item:
        _id(item["expectedOp"])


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
        if not self._types or not all(_kind(kind) for kind in self._types):
            raise ValueError("invalid_types")

    def _request(self, method, path, data=None, *, resource="records"):
        url = self._origin
        driver = http.client.HTTPSConnection if url.scheme == "https" else http.client.HTTPConnection
        conn = driver(url.hostname, url.port, timeout=30)
        headers = {"Authorization": "Bearer " + self._token, "X-Zone-Id": self._zone,
                   "Accept": "application/json"}
        body = None
        if data is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(data, allow_nan=False, ensure_ascii=False, separators=(",", ":")).encode()
            if len(body) > 1024 * 1024:
                raise ValueError("request_too_large")
        try:
            conn.request(method, "/v1/" + resource + path, body, headers)
            response = conn.getresponse()
            if response.status not in (200, 201):
                index = None
                if resource == "sync" and method == "POST" and 400 <= response.status < 500:
                    try:
                        problem = json.loads(response.read(8192))
                        value = problem.get("failedIndex") if isinstance(problem, dict) else None
                        if _number(value) and value < len(data["operations"]):
                            index = value
                    except (ValueError, RecursionError):
                        pass
                raise TupaError(response.status, "request_failed", index)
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

    def _record(self, record, expected_id=None, kind=None, *, feed=False):
        if (not isinstance(record, dict) or record.get("zoneId") != self._zone
                or not _kind(record.get("type")) or (not feed and record["type"] not in self._types)
                or (kind is not None and record["type"] != kind)
                or (expected_id is not None and record.get("id") != expected_id)
                or type(record.get("schemaVersion")) is not int or record["schemaVersion"] != 1
                or not isinstance(record.get("deleted"), bool)
                or not isinstance(record.get("updatedBy"), str) or not record["updatedBy"]
                or not isinstance(record.get("createdAt"), str) or not record["createdAt"]
                or not _clock(record.get("updatedAt")) or not isinstance(record.get("clocks"), dict)
                or any(not _clock(value) or value > record["updatedAt"] for value in record["clocks"].values())
                or not isinstance(record.get("payload"), dict)):
            raise TupaError(0, "invalid_record")
        try:
            _id(record.get("id"))
        except ValueError:
            raise TupaError(0, "invalid_record") from None
        return record

    def get(self, record_id):
        return self._record(self._request("GET", "/" + _id(record_id)), record_id)

    def page(self, kind, *, limit=30, offset=0):
        if kind not in self._types or type(limit) is not int or not 1 <= limit <= 100:
            raise ValueError("invalid_query")
        if not _number(offset):
            raise ValueError("invalid_offset")
        query = urlencode({"type": kind, "limit": limit, "offset": offset})
        page = self._request("GET", "?" + query)
        items, cursor = page.get("items"), page.get("next")
        if (not isinstance(items, list) or len(items) > limit or "next" not in page
                or (cursor is not None and (not _number(cursor) or cursor <= offset))):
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
        current = self._record(result, record["id"], record["type"])
        if "deleted" in change and current["deleted"] is not change["deleted"]:
            raise TupaError(0, "invalid_receipt")
        return current

    def update(self, record, patch, *, op, expected_op=None):
        if not isinstance(patch, dict) or not patch or record.get("deleted"):
            raise ValueError("invalid_patch")
        return self._revise(record, {"patch": patch}, op, expected_op)

    def delete(self, record, *, op, expected_op=None):
        return self._revise(record, {"deleted": True}, op, expected_op)

    def restore(self, record, *, op, expected_op=None):
        """Undo a reviewed tombstone. No unguarded historical overwrite."""
        if not self._record(record)["deleted"]:
            raise ValueError("not_deleted")
        return self._revise(record, {"deleted": False}, op, expected_op)

    def history(self, record_id, *, offset=0):
        """One page of up to 25 historical snapshots, newest sequence first."""
        if not _number(offset):
            raise ValueError("invalid_offset")
        result = self._request("GET", "/" + _id(record_id) + "/history?offset=" + str(offset))
        items = result.get("items")
        if not isinstance(items, list) or len(items) > 25:
            raise TupaError(0, "invalid_history")
        previous = None
        snapshots = []
        for item in items:
            seq = item.get("seq") if isinstance(item, dict) else None
            if not _number(seq) or not seq or (previous is not None and seq >= previous):
                raise TupaError(0, "invalid_history")
            snapshots.append({"seq": seq, "record": self._record(item.get("record"), record_id)})
            previous = seq
        return {"items": snapshots, "next": offset + 25 if len(items) == 25 else None}

    def pull(self, cursor=0, *, limit=30):
        """Read a full zone page, returning only selected types and the raw page cursor."""
        if not _number(cursor) or type(limit) is not int or not 1 <= limit <= 100:
            raise ValueError("invalid_query")
        query = urlencode({"cursor": cursor, "limit": limit})
        result = self._request("GET", "?" + query, resource="sync")
        items = result.get("items")
        more = result.get("hasMore")
        if (result.get("zoneId") != self._zone or not isinstance(items, list) or len(items) > limit
                or type(more) is not bool or (more and not items) or not _number(result.get("cursor"))):
            raise TupaError(0, "invalid_feed")
        selected = []
        for item in items:
            seq = item.get("seq") if isinstance(item, dict) else None
            if not _number(seq) or seq <= cursor:
                raise TupaError(0, "invalid_feed")
            record = self._record(item.get("record"), feed=True)
            if record["type"] in self._types:
                selected.append({"seq": seq, "record": record})
            cursor = seq
        if cursor != result["cursor"]:
            raise TupaError(0, "invalid_feed")
        return {"zoneId": self._zone, "items": selected, "cursor": cursor, "hasMore": more}

    def pull_pages(self, cursor=0, *, limit=30, max_pages=8):
        """Stop at the current end or the page budget. Persist each page before advancing."""
        if type(max_pages) is not int or not 1 <= max_pages <= 1000:
            raise ValueError("invalid_page_budget")
        for _ in range(max_pages):
            page = self.pull(cursor, limit=limit)
            cursor, more = page["cursor"], page["hasMore"]
            yield page
            if not more:
                return

    def push(self, operations):
        """Send one ordered batch with caller-retained IDs and an explicit type on every operation."""
        if not isinstance(operations, list) or not 1 <= len(operations) <= 10:
            raise ValueError("invalid_batch")
        for operation in operations:
            _operation(operation, self._types)
        if len({operation["op"] for operation in operations}) != len(operations):
            raise ValueError("duplicate_operation")
        result = self._request("POST", "", {"operations": operations}, resource="sync")
        items = result.get("items")
        if not isinstance(items, list) or len(items) != len(operations):
            raise TupaError(0, "invalid_receipt")
        return {"items": [self._record(row, op["id"], op["type"])
                          for row, op in zip(items, operations)]}
