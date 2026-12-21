"""Replay frozen, synthetic adapter calls over a private subprocess pipe."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parent
LIMIT = 2 * 1024 * 1024


def unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate_field")
    return result


def decode(raw):
    return json.loads(raw.decode("utf8"), object_pairs_hook=unique)


def same(left, right):
    # JSON booleans are not numbers. Some SQL adapters return 1.0 for 1.
    if type(left) in (float, int):
        return type(right) in (float, int) and left == right
    if type(left) is not type(right):
        return False
    if isinstance(left, dict):
        return left.keys() == right.keys() and all(same(left[k], right[k]) for k in left)
    if isinstance(left, list):
        return len(left) == len(right) and all(same(a, b) for a, b in zip(left, right))
    return left == right


def request(suite):
    calls = [{"method": step["method"], "args": step["args"]} for step in suite["cases"]]
    return {"version": 1, "protocol": suite["protocol"], "operations": calls}


def verify(suite, result):
    cases = suite["cases"]
    if (type(result) is not dict or result.keys() != {"version", "protocol", "results"}
            or type(result["version"]) is not int or result["version"] != 1
            or result["protocol"] != suite["protocol"]
            or type(result["results"]) is not list or len(result["results"]) != len(cases)):
        raise ValueError("invalid_reply")
    return [case["id"] for case, item in zip(cases, result["results"])
            if not same(case["expected"], item)]


def replay(command, payload, timeout=30):
    # Trusted bridge only. Keep the implementation outside this directory and
    # supply no credentials. Never reflect stdout, stderr or command arguments.
    env = {name: os.environ[name] for name in ("PATH", "LANG", "SYSTEMROOT") if name in os.environ}
    with tempfile.TemporaryDirectory(prefix="tupa-adapter-") as folder:
        with tempfile.TemporaryFile() as output:
            result = subprocess.run(command, input=json.dumps(payload, allow_nan=False).encode("utf8"),
                                    cwd=folder, env=env, stdout=output, stderr=subprocess.DEVNULL,
                                    timeout=timeout, check=False)
            if result.returncode or output.tell() > LIMIT:
                raise ValueError("invalid_run")
            output.seek(0)
            return decode(output.read(LIMIT + 1))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--suite", required=True, choices=["sqlite", "objects", "tasks", "vectors"])
    parser.add_argument("bridge", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.bridge
    if not command or command[0] != "--" or len(command) < 2:
        parser.error("supply a trusted disposable bridge after --")
    raw = (ROOT / (args.suite + ".json")).read_bytes()
    suite = decode(raw)
    ids = [case["id"] for case in suite["cases"]]
    if suite["version"] != 1 or not ids or len(ids) != len(set(ids)):
        raise SystemExit("invalid_suite")
    report = {"version": 1, "protocol": suite["protocol"], "suite": hashlib.sha256(raw).hexdigest(),
              "ok": False, "passed": [], "failed": ids}
    try:
        failed = verify(suite, replay(command[1:], request(suite)))
        report.update(ok=not failed, failed=failed, passed=[name for name in ids if name not in failed])
    except (OSError, ValueError, RecursionError, subprocess.SubprocessError):
        report["error"] = "bridge_failed"
    print(json.dumps(report, separators=(",", ":")))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
