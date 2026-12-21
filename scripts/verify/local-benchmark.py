"""Disposable Node host for the independent workload benchmark on macOS/Linux."""

import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--groups', type=int, default=25)
parser.add_argument('--seed', type=int, default=42)
parser.add_argument('--compare-pinned', action='store_true')
args = parser.parse_args()
env = {k: os.environ[k] for k in ('PATH', 'HOME', 'TMPDIR', 'LANG') if k in os.environ}


def measure(host):
    with tempfile.TemporaryDirectory(prefix='tupa-benchmark-') as tmp:
        root = Path(tmp)
        work = root / 'fixture'
        data = root / 'storage'
        subprocess.run(['node', ROOT / 'scripts/verify/synthetic-data.mjs', work, '--groups', str(args.groups),
                        '--seed', str(args.seed), '--format', 'sync'], cwd=root, env=env,
                       stdout=subprocess.DEVNULL, check=True)
        shutil.copytree(host / 'server/storage/migrations', root / 'server/storage/migrations')
        key = secrets.token_hex(32)
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        child = subprocess.Popen(['node', host / 'dist/server.mjs'], cwd=root, stdout=subprocess.DEVNULL,
                                 env=dict(env, PORT=str(port), TUPA_DATA=str(data), TUPA_AI='off',
                                          TUPA_BOOTSTRAP=key))
        try:
            for _ in range(150):
                if child.poll() is not None:
                    raise SystemExit('Server exited during startup')
                try:
                    with socket.create_connection(('127.0.0.1', port), timeout=.2):
                        break
                except OSError:
                    time.sleep(.1)
            else:
                raise SystemExit('Server startup timed out')
            result = subprocess.check_output(
                [sys.executable, '-I', '-B', ROOT / 'conformance/benchmark.py', '--workload', work / 'sync.ndjson'],
                env=dict(env, TUPA_TEST_URL=f'http://127.0.0.1:{port}', TUPA_DISPOSABLE='1',
                         TUPA_TEST_BOOTSTRAP=key), cwd=root)
        finally:
            if child.poll() is None:
                child.terminate()
                for _ in range(200):
                    pid, status, usage = os.wait4(child.pid, os.WNOHANG)
                    if pid:
                        child.returncode = os.waitstatus_to_exitcode(status)
                        break
                    time.sleep(.05)
                else:
                    child.kill()
                    child.wait()
                    raise SystemExit('Server failed to stop')
            else:
                raise SystemExit('Server stopped unexpectedly')
        if child.returncode:
            raise SystemExit('Server returned nonzero status')
        report = json.loads(result)
        report['metrics']['peakRssBytes'] = usage.ru_maxrss * (1 if sys.platform == 'darwin' else 1024)
        report['metrics']['dataBytes'] = sum(f.stat().st_size for f in data.rglob('*') if f.is_file())
        return report


if args.compare_pinned:
    sys.path[:0] = [str(ROOT / 'scripts/verify'), str(ROOT / 'conformance')]
    from pinned_host import build_pinned, REVISIONS
    from benchmark import compare
    with tempfile.TemporaryDirectory(prefix='tupa-pinned-') as tmp:
        old = build_pinned(Path(tmp), 'performance')
        # Reverse the order between pairs while retaining every observation.
        runs = {'before': [], 'after': []}
        for label in ('before', 'after', 'after', 'before', 'before', 'after'):
            runs[label].append(measure(old if label == 'before' else ROOT))
        result = compare(runs['before'], runs['after'], 25)
        print(json.dumps({'baseline': REVISIONS['performance'], 'runs': runs,
                          'comparison': result}, allow_nan=False))
        if result['regressions']:
            print('Review metrics outside the 25% budget: ' + ', '.join(result['regressions']),
                  file=sys.stderr)
else:
    print(json.dumps(measure(ROOT)))
