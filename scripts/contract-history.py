"""Run unmodified pinned wire suites against a fresh standalone build for each."""

import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time

ROOT = Path(__file__).resolve().parents[1]
# Full commit, fingerprint and successful case count from each reviewed baseline.
BASELINES = (
    ("6bee565649f32f5e3ada9018afd785f467514eec",
     "c9933955bb87e5a64380c61a6e7aaa0b813a7046ac13c6c97daf7e9845a25a6a", 71),
    ("1eb251c369124964caaf1a375087633fe03e84cb",
     "8eee9eae96156193cbcc4ce7a6a5c0d0fdb0271e64747e8a5f2c8b3d7d65a03c", 99),
    ("31e36f99c53bfb7f203ede02fc674f904e4f7a75",
     "d9dd9f119c7e1ab18ff2c3508c5abbbb900925c5bc7601a38770d56abc363d0d", 126),
    ("8a0c9e1a074e4ba3f4bb3fa5f5130092d77e45a4",
     "c6635bd8016243692c0522691a75a5322001562805b513390df610671819ef70", 142),
)


def extract(folder, revision, expected):
    # Read only checked-in tests, never the server or startup scripts of an old release.
    tree = revision + ":conformance/v1"
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=ROOT)

    checksum = hashlib.sha256()
    for name in sorted(git("ls-tree", "--name-only", tree).decode().splitlines()):
        if not (name.endswith(".py") or name == "snapshot.json"):
            continue
        if Path(name).name != name or not name.isascii():
            raise SystemExit("Unexpected test path")
        data = git("show", tree + "/" + name)
        checksum.update(name.encode() + b"\0" + data + b"\0")
        (folder / name).write_bytes(data)
    if checksum.hexdigest() != expected:
        raise SystemExit("Unexpected suite fingerprint for " + revision)


def verify(revision, expected, count):
    with TemporaryDirectory(prefix="tupa-history-") as temp:
        root = Path(temp)
        suite = root / "suite"
        suite.mkdir()
        extract(suite, revision, expected)
        shutil.copytree(ROOT / "server/storage/migrations", root / "server/storage/migrations")
        env = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR", "LANG", "SystemRoot") if k in os.environ}
        key = secrets.token_hex(32)
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        child = subprocess.Popen(["node", ROOT / "dist/server.mjs"], cwd=root,
                                 env=dict(env, TUPA_BOOTSTRAP=key, TUPA_AI="off",
                                          TUPA_ORIGIN=f"http://localhost:{port}", PORT=str(port)))
        try:
            for _ in range(150):
                if child.poll() is not None:
                    raise SystemExit("Candidate exited during startup")
                try:
                    with socket.create_connection(("127.0.0.1", port), timeout=0.1):
                        break
                except OSError:
                    time.sleep(0.1)
            else:
                raise SystemExit("Candidate startup timed out")
            report = json.loads(subprocess.check_output(
                [sys.executable, "-I", "-B", "run.py"], cwd=suite, timeout=300,
                env=dict(env, TUPA_DISPOSABLE="1", TUPA_TEST_URL=url, TUPA_TEST_BOOTSTRAP=key)))
            if (report["protocol"] != 1 or report["suite"] != expected or report["scale"] != 0
                    or report["ok"] is not True or report["failed"]
                    or len(set(report["passed"])) != count or len(report["passed"]) != count):
                raise SystemExit("Incomplete baseline for " + revision)
            print(f"{revision[:10]} verified {count} historic HTTP and MCP cases", flush=True)
        finally:
            if child.poll() is None:
                child.terminate()
            try:
                child.wait(timeout=15)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
                raise SystemExit("Candidate failed to stop")


if __name__ == "__main__":
    for baseline in BASELINES:
        verify(*baseline)
