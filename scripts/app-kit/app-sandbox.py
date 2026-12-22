"""Run trusted test templates and a fresh loopback service with isolated data."""

import json
import os
from pathlib import Path
from queue import Queue
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from threading import Thread

ROOT = Path(__file__).resolve().parents[2]


def exercise(node, inputs):
    with tempfile.TemporaryDirectory(prefix="tupa-app-test-") as folder:
        root = Path(folder)
        shutil.copytree(ROOT / "server/storage/migrations", root / "server/storage/migrations")
        contract = ("scripts/app-kit/declared-contract.py" if inputs["manifest"]["version"] == 2
                    else "scripts/app-kit/app-contract.py")
        for source, name in ((contract, "test_app.py"),
                             ("scripts/app-kit/tupa_client.py", "tupa_client.py"),
                             ("conformance/v1/wire.py", "wire.py")):
            shutil.copyfile(ROOT / source, root / name)
        for name in ("manifest", "examples"):
            (root / (name + ".json")).write_text(json.dumps(inputs[name]), encoding="utf8")
        key = secrets.token_hex(32)
        env = {k: os.environ[k] for k in ("PATH", "SYSTEMROOT", "LANG") if k in os.environ}
        server_env = dict(env, TUPA_HOST="127.0.0.1", PORT="0", TUPA_BOOTSTRAP=key,
                          TUPA_AI="off", TUPA_DATA=str(root / "data"), TUPA_REGISTRATION="closed")
        # Let the OS allocate the port. Never send the setup credential to
        # an address discovered by probing for an unused port before startup.
        server = subprocess.Popen([node, ROOT / "dist/server.mjs"], cwd=root, env=server_env,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        try:
            ready = Queue()
            Thread(target=lambda: ready.put(server.stdout.readline(128)), daemon=True).start()
            match = re.fullmatch(rb"Tupa listening on port ([0-9]{1,5})\r?\n", ready.get(timeout=15))
            if not match or server.poll() is not None:
                raise RuntimeError("sandbox_startup_failed")
            origin = "http://127.0.0.1:" + match.group(1).decode("ascii")
            test_env = dict(env, TUPA_TEST_BOOTSTRAP=key, TUPA_TEST_URL=origin, TUPA_DISPOSABLE="1")
            subprocess.run([sys.executable, "-I", "-B", "test_app.py"], cwd=root, env=test_env,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           check=True, timeout=90)
        finally:
            server.terminate()
            try:
                server.wait(timeout=15)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()
                raise
            finally:
                server.stdout.close()


if __name__ == "__main__":
    try:
        exercise(sys.argv[1], json.load(sys.stdin))
    except Exception:
        raise SystemExit("sandbox_failed") from None
