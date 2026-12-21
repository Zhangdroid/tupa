"""Seeded v1 sync soak. Standard library only. Use a fresh disposable host."""

import argparse
import hashlib
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wire import Case


def uid(number):
    return f"01906000-0020-7000-8000-{number:012x}"


def check(condition, stage):
    if not condition:
        raise AssertionError(stage)


def workload(seed, rounds):
    # Park-Miller scheduling keeps the same operation trace across Python releases.
    state = seed

    def pick(limit):
        nonlocal state
        state = state * 16807 % 2147483647
        return state % limit

    yield [{"id": uid(i), "op": uid(100 + i), "type": "tupa.task",
            "patch": {"title": f"Initial {i}", "label": "initial"},
            "clock": f"1720000000000-{i:06d}-{uid(16)}"} for i in range(8)]
    for index in range(rounds):
        edits = []
        for slot in range(8):
            n = index * 8 + slot + 1
            device = pick(5)
            # Simulate delayed devices up to 32 rounds behind the writer.
            bucket = max(1, index + 1 - pick(33))
            op = {"id": uid(pick(8)), "op": uid(1000 + n),
                  "clock": f"{1720000000000 + bucket}-{n:06d}-{uid(16 + device)}"}
            kind = pick(6)
            if kind < 2:
                op["deleted"] = bool(kind)
            elif kind == 2:
                op["unset"] = ["label"]
            elif kind == 3:
                op["patch"] = {"label": f"位置 {n}"}
            else:
                op["patch"] = {"title": f"Revision {n}", f"d{device}": n}
            edits.append(op)
        yield edits


def expected(state, op):
    # The maximum stamp defines each value independently of arrival order.
    fields = state.setdefault(op["id"], {})
    assignments = {f"p:{key}": value for key, value in op.get("patch", {}).items()}
    assignments.update({f"p:{key}": None for key in op.get("unset", [])})
    if "deleted" in op:
        assignments["deleted"] = op["deleted"]
    for name, value in assignments.items():
        fields[name] = max(fields.get(name, ("", None)), (op["clock"], value))
    return {"id": op["id"], "type": "tupa.task", "schemaVersion": 1,
            "deleted": fields.get("deleted", ("", False))[1],
            "payload": {k[2:]: v for k, (_, v) in fields.items() if k.startswith("p:") and v is not None},
            "clocks": {k: stamp for k, (stamp, _) in fields.items()},
            "updatedAt": max(stamp for stamp, _ in fields.values())}


def simulate(api, seed, rounds):
    state, latest, waiting = {}, {}, []
    trace = hashlib.sha256()
    cursor = pages = events = retries = failures = 0
    for index, batch in enumerate(workload(seed, rounds)):
        body = {"operations": batch}
        if index and index % 4 == 1:
            at = 1 + index % 6
            bad = [*batch[:at], {**batch[at], "unset": ["constructor"]}, *batch[at + 1:]]
            failure = api.post("sync", {"operations": bad}, 400)
            check(failure.get("failedIndex") == at, "partial batch failure index")
            failures += 1
        if index % 3 == 2:
            api.post("sync", body)  # Discard committed receipts, then replay the exact batch.
            retries += 1
        receipt = api.post("sync", body)
        check(len(receipt["items"]) == len(batch), "receipt length")
        for op, row in zip(batch, receipt["items"]):
            model = expected(state, op)
            check(row["zoneId"] == api.zone, "receipt zone")
            check(all(row[k] == v for k, v in model.items()), f"receipt model at batch {index}")
            trace.update(json.dumps(model, sort_keys=True, separators=(",", ":")).encode() + b"\n")
            latest[op["id"]] = row
            waiting.append(row)
            events += 1
        if index == 0:
            initial = (body, receipt)
        if index and (index % 11 == 0 or index == rounds):
            check(api.post("sync", initial[0]) == initial[1], "late replay")
            retries += 1
        # Drain frequently so even the long profile has bounded client memory.
        if index % 7 != 6 and index != rounds:
            continue
        while waiting:
            limit = 1 + (seed + pages * 13) % 30
            path = f"sync?cursor={cursor}&limit={limit}"
            page = api.get(path)
            if pages % 4 == 0:
                check(api.get(path) == page, "cursor retry")
                retries += 1
            check(page["zoneId"] == api.zone and 0 < len(page["items"]) <= limit, "feed page")
            for item in page["items"]:
                check(item["seq"] > cursor, "feed order")
                cursor = item["seq"]
                check(waiting and item["record"] == waiting.pop(0), "feed vs receipts")
            check(page["cursor"] == cursor and page["hasMore"] is bool(waiting), "cursor advance")
            pages += 1
    tail = api.get(f"sync?cursor={cursor}")
    check(tail["items"] == [] and tail["cursor"] == cursor and not tail["hasMore"], "duplicate")
    for key, row in latest.items():
        check(api.get("records/" + key) == row, "final record")
    return {"seed": seed, "rounds": rounds, "events": events, "pages": pages, "replays": retries,
            "partialFailures": failures, "traceSha256": trace.hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds", type=int, default=256)
    parser.add_argument("--seed", type=int, default=1729)
    args = parser.parse_args()
    if not 1 <= args.seed < 2147483647 or not 1 <= args.rounds <= 10000:
        parser.error("Expected seed in [1, 2147483646] and rounds in [1, 10000]")
    try:
        Case.provision()
        zone = Case.owner.post("zones", {"name": "Seeded sync simulation"}, 201)["id"]
        result = simulate(Case.owner.in_zone(zone), args.seed, args.rounds)
    except Exception as error:
        # Never print response bodies, credentials or endpoint URLs.
        print(json.dumps({"version": 1, "ok": False, "seed": args.seed, "rounds": args.rounds,
                          "failure": type(error).__name__}))
        return 1
    print(json.dumps({"version": 1, "ok": True, **result}, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
