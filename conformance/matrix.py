"""Compare independent Tupa wire reports offline. Python 3.9+, stdlib only."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import sys
import zipfile
import zlib

MAX_REPORT = 8 * 1024 * 1024
TIMINGS = ("cityP95Ms", "writeAndIndexMs")
QUALITY = tuple(language + "." + name for language in ("en", "zh")
                for name in ("recallAt10", "returnedPrecisionAt10"))
IDENTIFIER = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,255}")


def require(condition):
    if not condition:
        raise ValueError("Invalid report")


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result)
        result[key] = value
    return result


def parse(raw):
    require(len(raw) <= MAX_REPORT)
    report = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
    require(isinstance(report, dict))
    require(type(report.get("protocol")) is int and report["protocol"] > 0)
    require(type(report.get("scale")) is int and report["scale"] >= 0)
    require(isinstance(report.get("suite"), str) and re.fullmatch("[a-f0-9]{64}", report["suite"]))
    require(type(report.get("ok")) is bool)
    for key in ("passed", "failed"):
        cases = report.get(key)
        require(isinstance(cases, list))
        require(all(isinstance(case, str) and IDENTIFIER.fullmatch(case) for case in cases))
        require(len(set(cases)) == len(cases))
    require(not set(report["passed"]).intersection(report["failed"]))
    metrics = report.get("metrics", {})
    require(isinstance(metrics, dict))
    # Only known numeric observations can reach a report. Ignore extra metadata,
    # including transcript text, errors, request headers and provider information.
    selected = {}
    for key in TIMINGS + QUALITY:
        parent, _, name = key.rpartition(".")
        values = metrics.get(parent, {}) if parent else metrics
        require(isinstance(values, dict))
        if name not in values:
            continue
        value = values[name]
        require(type(value) in (int, float) and math.isfinite(value) and value >= 0)
        require(value <= (1 if key in QUALITY else 2**53 - 1))
        selected[key] = value
    report["metrics"] = selected
    return report


def frozen(path):
    # Read data only. No files are extracted, imported or executed.
    with zipfile.ZipFile(path) as bundle:
        members = bundle.infolist()
        require(len(members) <= 1024 and sum(m.file_size for m in members) <= 32 * 1024 * 1024)
        names = [m.filename for m in members]
        require(len(set(names)) == len(names))
        require(all(re.fullmatch(r"v1/[a-zA-Z0-9_.-]+", m.filename) and
                    m.file_size <= MAX_REPORT for m in members))
        require({"v1/run.py", "v1/wire.py", "v1/snapshot.json", "v1/baseline.json"} <= set(names))
        report = parse(bundle.read("v1/baseline.json"))
        checksum = hashlib.sha256()
        for name in sorted(names):
            if name.endswith(".py") or name == "v1/snapshot.json":
                checksum.update(name[3:].encode() + b"\0" + bundle.read(name) + b"\0")
        require(report["protocol"] == 1 and report["scale"] == 0)
        require(report["suite"] == checksum.hexdigest())
        return report


def load(path, baseline=False):
    if baseline and path.suffix.lower() == ".zip":
        return frozen(path)
    with path.open("rb") as stream:
        return parse(stream.read(MAX_REPORT + 1))


def metric_changes(previous, current, slowdown, drop):
    for key in TIMINGS + QUALITY:
        timing = key in TIMINGS
        threshold = slowdown if timing else drop
        a, b = previous.get(key), current.get(key)
        if a is None and b is None and threshold is None:
            continue
        delta = b - a if a is not None and b is not None else None
        percent = 100 * delta / a if delta is not None and a else None
        if percent is not None and not math.isfinite(percent):
            percent = None
        cost = percent if timing else (-delta if delta is not None else None)
        state = "unmeasured" if cost is None else "measured"
        if threshold is not None and cost is not None and cost > threshold and not math.isclose(cost, threshold):
            state = "regression"
        yield {"metric": key, "baseline": a, "candidate": b, "delta": delta,
               "percent": percent, "state": state, "required": threshold is not None}


def compare(label, baseline, candidate, args):
    result = {"label": label, "state": "incomparable", "issues": []}
    issues = result["issues"]
    for key in ("protocol", "suite", "scale"):
        result[key] = baseline[key]
        if baseline[key] != candidate[key]:
            issues.append("different_" + key)
    if not baseline["ok"] or baseline["failed"] or not baseline["passed"]:
        issues.append("invalid_baseline")
    if issues:
        return result
    expected = set(baseline["passed"])
    passed, failed = set(candidate["passed"]), set(candidate["failed"])
    missing = expected - passed - failed
    extra = (passed | failed) - expected
    result["cases"] = {"expected": len(expected), "passed": len(passed & expected),
                       "failed": sorted(failed), "missing": sorted(missing), "extra": sorted(extra)}
    faults = {case for case in expected if case.startswith(tuple(args.fault_prefix))}
    result["faults"] = {"expected": len(faults), "passed": len(faults & passed),
                        "failed": sorted(faults & failed), "missing": sorted(faults & missing)}
    if not candidate["ok"]:
        issues.append("candidate_failed")
    for cases, issue in ((failed, "failed_cases"), (missing, "missing_cases"), (extra, "extra_cases")):
        if cases:
            issues.append(issue)
    if args.require_faults and not faults:
        issues.append("no_fault_coverage")
    changes = list(metric_changes(baseline["metrics"], candidate["metrics"],
                                  args.max_slowdown_percent, args.max_quality_drop))
    result["metrics"] = changes
    for change in changes:
        if change["required"] and change["state"] != "measured":
            issues.append(change["state"] + "." + change["metric"])
    result["state"] = "failed" if issues else "passed"
    return result


def evaluate(pair, args):
    label, before, after = pair
    # A failed setup may leave no JSON. Still compare all other pairs. Never
    # print exception text, local paths, raw reports, or server responses.
    reports = []
    for role, path in (("baseline", before), ("candidate", after)):
        try:
            reports.append(load(Path(path), baseline=role == "baseline"))
        except (ValueError, KeyError, OSError, OverflowError, RecursionError, RuntimeError,
                zipfile.BadZipFile, zlib.error, EOFError):
            return {"label": label, "state": "invalid", "issues": ["unreadable_" + role]}
    return compare(label, *reports, args)


def render(data):
    print("# Compatibility matrix\n")
    print("| Target | Result | Passed | Fault cases | Issues |")
    print("| --- | --- | ---: | ---: | --- |")
    for row in data["pairs"]:
        def count(key):
            group = row.get(key)
            if not group or not group["expected"]:
                return "n/a"
            return f'{group["passed"]}/{group["expected"]}'
        print("|", row["label"], "|", row["state"], "|", count("cases"), "|",
              count("faults"), "|", ", ".join(row["issues"]), "|")
    for row in data["pairs"]:
        if "cases" not in row:
            continue
        print("\n##", row["label"], "\n")
        print(f'Protocol {row["protocol"]} · scale {row["scale"]} · suite `{row["suite"]}`')
        for group in ("failed", "missing", "extra"):
            for case in row["cases"][group]:
                print(f'- {group} `{case}`')
        if row["metrics"]:
            print("\n| Metric | Before | After | Change | Change % | Assessment |")
            print("| --- | ---: | ---: | ---: | ---: | --- |")
            for item in row["metrics"]:
                values = [item[k] for k in ("baseline", "candidate", "delta", "percent")]
                print("|", item["metric"], "|",
                      " | ".join("n/a" if v is None else f"{v:.6g}" for v in values),
                      "|", item["state"], "|")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pair", nargs=3, action="append", required=True,
                        metavar=("LABEL", "BASELINE", "CANDIDATE"))
    parser.add_argument("--format", choices=("json", "markdown"), default="json")
    parser.add_argument("--max-slowdown-percent", type=float)
    parser.add_argument("--max-quality-drop", type=float)
    parser.add_argument("--fault-prefix", action="append", default=["test_sync_faults."])
    parser.add_argument("--require-faults", action="store_true")
    args = parser.parse_args()
    labels = [pair[0] for pair in args.pair]
    if len(set(labels)) != len(labels) or not all(IDENTIFIER.fullmatch(label) for label in labels):
        parser.error("Use unique, short public labels with letters, numbers, dots, underscores or dashes.")
    if not all(IDENTIFIER.fullmatch(prefix) for prefix in args.fault_prefix):
        parser.error("Invalid fault prefix")
    for value in (args.max_slowdown_percent, args.max_quality_drop):
        if value is not None and (not math.isfinite(value) or value < 0):
            parser.error("Thresholds must be nonnegative and finite")
    if args.max_quality_drop is not None and args.max_quality_drop > 1:
        parser.error("Quality drop must be in [0, 1]")
    rows = [evaluate(pair, args) for pair in args.pair]
    ok = all(row["state"] == "passed" for row in rows)
    result = {"version": 1, "ok": ok, "pairs": rows, "settings": {
        "requireFaults": args.require_faults, "faultPrefixes": args.fault_prefix,
        "maxSlowdownPercent": args.max_slowdown_percent, "maxQualityDrop": args.max_quality_drop,
    }}
    if args.format == "markdown":
        render(result)
    else:
        print(json.dumps(result, allow_nan=False, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
