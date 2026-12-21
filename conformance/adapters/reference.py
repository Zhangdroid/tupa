"""Test bridge only. Never accept requests from a network or open existing data."""

import base64
import json
import sqlite3
import sys


def objects(method, args, store):
    key = args[0]
    if method == "get":
        return base64.b64encode(store[key]).decode("ascii") if key in store else None
    if method == "put":
        store[key] = base64.b64decode(args[1], validate=True)
    elif method == "delete":
        store.pop(key, None)
    else:
        raise ValueError()


def database(method, args, db):
    if method == "batch":
        with db:
            db.execute("BEGIN IMMEDIATE")
            for sql, *params in args[0]:
                db.execute(sql, params)
    elif method == "run":
        db.execute(args[0], args[1:])
        return db.execute("SELECT changes()").fetchone()[0]
    elif method == "all":
        return [dict(row) for row in db.execute(args[0], args[1:])]
    else:
        raise ValueError()


def main():
    payload = json.load(sys.stdin)
    protocol = payload["protocol"]
    if payload["version"] != 1 or protocol not in ("tupa.objects.v1", "tupa.sqlite.v1"):
        raise SystemExit(1)
    storage = {}
    db = sqlite3.connect(":memory:", isolation_level=None)
    db.execute("PRAGMA foreign_keys=ON")
    db.row_factory = sqlite3.Row
    results = []
    try:
        for call in payload["operations"]:
            try:
                method, args = call["method"], call["args"]
                value = (objects(method, args, storage) if protocol == "tupa.objects.v1"
                         else database(method, args, db))
                results.append({"ok": True, "value": value})
            except (ValueError, sqlite3.Error):
                results.append({"ok": False})
    finally:
        db.close()
    print(json.dumps({"version": 1, "protocol": protocol, "results": results}))


if __name__ == "__main__":
    main()
