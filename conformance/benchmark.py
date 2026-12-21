"""Measure a frozen synthetic request stream against any disposable v1 service."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import sys
from statistics import median
import time

sys.path.insert(0, str(Path(__file__).resolve().parent / 'v1'))
from wire import Case

LATENCIES = ('push', 'pull', 'retry', 'get')
QUANTILES = (50, 95)
MEASURES = ('writesPerSecond',) + tuple(f'{op}P{q}Ms' for op in LATENCIES for q in QUANTILES)
HOST = ('peakRssBytes', 'dataBytes')


def require(value):
    if not value:
        raise ValueError('invalid_workload_or_report')


def run(path):
    raw = path.read_bytes()
    batches = [json.loads(line) for line in raw.splitlines()]
    ids = []
    for batch in batches:
        operations = batch['operations']
        require(1 <= len(operations) <= 10)
        for op in operations:
            require(op['source'].startswith('synthetic:v1:'))
            ids.append(op['id'])
    require(ids and len(ids) == len(set(ids)))
    Case.provision()
    api = Case.owner.in_zone(Case.personal)
    timings = {op: [] for op in LATENCIES}

    def measure(name, call, *args):
        start = time.perf_counter_ns()
        result = call(*args)
        timings[name].append(max(time.perf_counter_ns() - start, 1))
        return result

    def receipt(batch, phase):
        got = measure(phase, api.post, 'sync', batch)['items']
        require([r['id'] for r in got] == [op['id'] for op in batch['operations']])
        require(all(r['zoneId'] == Case.personal and not r['deleted'] for r in got))

    for batch in batches:
        receipt(batch, 'push')
    seen, cursor = [], 0
    while True:
        page = measure('pull', api.get, f'sync?cursor={cursor}&limit=100')
        for row in page['items']:
            require(row['seq'] > cursor and row['record']['zoneId'] == Case.personal)
            cursor = row['seq']
            seen.append(row['record']['id'])
        require(len(seen) <= len(ids) and page['cursor'] == cursor)
        if not page['hasMore']:
            break
        require(page['items'])
    require(seen == ids)
    # Include both early and late records, with at most 100 sampled positions.
    for i in range(min(100, len(batches))):
        index = i * (len(batches) - 1) // max(1, min(100, len(batches)) - 1)
        batch = batches[index]
        receipt(batch, 'retry')
        op = batch['operations'][0]
        record = measure('get', api.get, 'records/' + op['id'])
        require(record['id'] == op['id'] and record['payload'] == op['patch'])
    require(not api.get(f'sync?cursor={cursor}')['items'])
    metrics = {'writesPerSecond': len(ids) * 1e9 / sum(timings['push'])}
    for name, samples in timings.items():
        samples.sort()
        for q in QUANTILES:
            metrics[f'{name}P{q}Ms'] = samples[math.ceil(len(samples) * q / 100) - 1] / 1e6
    return {'version': 1, 'workload': hashlib.sha256(raw).hexdigest(), 'records': len(ids),
            'samples': {key: len(series) for key, series in timings.items()}, 'metrics': metrics}


def validate(report):
    require(type(report['version']) is int and report['version'] == 1)
    require(type(report['records']) is int and report['records'] > 0)
    require(re.fullmatch('[a-f0-9]{64}', report['workload']))
    require(set(report['samples']) == set(LATENCIES))
    require(all(type(n) is int and n > 0 for n in report['samples'].values()))
    metrics = report['metrics']
    require(set(metrics) in (set(MEASURES), set(MEASURES + HOST)))
    require(all(type(v) in (int, float) and math.isfinite(v) and v > 0 for v in metrics.values()))
    require(all(metrics[op+'P50Ms'] <= metrics[op+'P95Ms'] for op in LATENCIES))


def series(runs):
    if not isinstance(runs, list):
        runs = [runs]
    require(runs)
    first = runs[0]
    for item in runs:
        validate(item)
        require(all(first[key] == item[key] for key in ('workload', 'records', 'samples')))
        require(first['metrics'].keys() == item['metrics'].keys())
    return len(runs), dict(first, metrics={key: median(run['metrics'][key] for run in runs)
                                         for key in first['metrics']})


def compare(before, after, budget):
    count, before = series(before)
    repeats, after = series(after)
    require(count == repeats)
    validate(before)
    validate(after)
    require(math.isfinite(budget) and budget >= 0)
    require(all(before[key] == after[key] for key in ('workload', 'records', 'samples')))
    require(before['metrics'].keys() == after['metrics'].keys())
    changes, regressions = {}, []
    for name in sorted(before['metrics']):
        a, b = before['metrics'][name], after['metrics'][name]
        change = 100 * (b - a) / a
        require(math.isfinite(change))
        changes[name] = round(change, 3)
        if (-change if name == 'writesPerSecond' else change) > budget:
            regressions.append(name)
    return {'version': 1, 'records': before['records'], 'workload': before['workload'],
            'runsPerVersion': count, 'before': before['metrics'], 'after': after['metrics'],
            'budgetPercent': budget, 'changePercent': changes, 'regressions': regressions}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--workload', type=Path)
    mode.add_argument('--compare', type=Path, nargs=2)
    parser.add_argument('--budget', type=float, default=25)
    args = parser.parse_args()
    try:
        if args.workload:
            report = run(args.workload)
            validate(report)
        else:
            a, b = [json.loads(file.read_bytes()) for file in args.compare]
            report = compare(a, b, args.budget)
        print(json.dumps(report, allow_nan=False))
        sys.exit(1 if report.get('regressions') else 0)
    except Exception:
        raise SystemExit('Benchmark failed or reports are incompatible') from None
