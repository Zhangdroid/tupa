"""Build only reviewed historical hosts with local dependencies and no install step."""

import os
from pathlib import Path
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[2]
REVISIONS = {
    "recovery": "31e36f99c53bfb7f203ede02fc674f904e4f7a75",
    "performance": "8a0c9e1a074e4ba3f4bb3fa5f5130092d77e45a4",
}


def build_pinned(folder, profile):
    revision = REVISIONS[profile]
    env = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR", "LANG") if k in os.environ}
    old = folder / "previous"
    old.mkdir()
    archive = folder / "previous.zip"
    subprocess.run(["git", "archive", "--format=zip", "-o", archive, revision,
                    "server", "packages", "scripts", "tsconfig.base.json", "package.json"],
                   cwd=ROOT, env=dict(env, GIT_NO_REPLACE_OBJECTS="1", GIT_NO_LAZY_FETCH="1"), check=True, timeout=30)
    with zipfile.ZipFile(archive) as src:
        src.extractall(old)
    # Resolve the old workspace packages before the installed external dependencies.
    scoped = old / "node_modules/@tupa"
    scoped.mkdir(parents=True)
    for name in ("schemas", "sdk", "tokens"):
        (scoped / name).symlink_to(old / "packages" / name, target_is_directory=True)
    subprocess.run([ROOT / "node_modules/.bin/esbuild", "server/runtime/node.ts",
                    "--bundle", "--platform=node", "--format=esm", "--target=node24",
                    "--outfile=dist/server.mjs",
                    "--banner:js=import { createRequire as tupaRequire } from 'node:module'; const require=tupaRequire(import.meta.url)"],
                   cwd=old, env=dict(env, NODE_PATH=str(ROOT / "node_modules")),
                   check=True, timeout=60)
    return old
