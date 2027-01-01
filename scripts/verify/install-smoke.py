"""Exercise the actual local installer on a clean, committed source snapshot."""

from contextlib import contextmanager
import json
import os
from pathlib import Path
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit
import zipfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'conformance/v1'))
from wire import Client


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def build_progress(root):
    """Only completed artifacts extend the wait, never log output or setup keys."""
    web = root / 'dist/web'
    apps = int((web / 'index.html').is_file()) + sum(1 for _ in web.glob('*/index.html'))
    return (root / 'dist/server.mjs').is_file(), apps


@contextmanager
def running(root, env, command):
    with tempfile.TemporaryFile() as log:
        child = subprocess.Popen(command, cwd=root, env=env, stdout=log, stderr=subprocess.STDOUT,
                                 stdin=subprocess.DEVNULL, start_new_session=True)
        try:
            marker = ('Tupa listening on port ' + env['PORT'] + '\n').encode()
            # The installer builds every bundled web app in sequence. On a busy
            # host a healthy build can outlast the two-minute readiness window.
            start = time.monotonic()
            progress = build_progress(root)
            idle = start + 120
            check = start + 1
            while True:
                if child.poll() is not None:
                    # Never upload raw setup logs. They may include a one-time key.
                    tail = os.pread(log.fileno(), 32768, max(0, os.fstat(log.fileno()).st_size - 32768))
                    markers = (b'ERR_PNPM_NO_OFFLINE_TARBALL', b'ERR_PNPM_LOCKFILE',
                               b'ERR_PNPM', b'ENOENT', b'ECONNREFUSED', b'MODULE_NOT_FOUND',
                               b'ERR_MODULE_NOT_FOUND', b'Install Node.js', b'pnpm did not finish',
                               b'Build failed', b'EADDRINUSE')
                    reason = next((code.decode() for code in markers if code in tail), 'unknown')
                    stage = 'server' if (root / 'dist/server.mjs').exists() else 'dependencies or build'
                    raise SystemExit(f'Installer exited before readiness ({stage}, {reason})')
                if marker in os.pread(log.fileno(), 4096, max(0, os.fstat(log.fileno()).st_size - 4096)):
                    break
                now = time.monotonic()
                if now >= check:
                    current = build_progress(root)
                    if current > progress:
                        progress = current
                        idle = now + 120
                    check = now + 1
                if now >= idle or now >= start + 600:
                    stage = 'server built' if progress[0] else 'dependencies or server build'
                    raise SystemExit(f'Installer timed out ({stage}, {progress[1]} web apps built)')
                time.sleep(0.1)
            yield
        finally:
            try:
                os.killpg(child.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid, signal.SIGKILL)
                child.wait()
                raise SystemExit('Installer failed to stop')


def exercise(temp):
    archive = temp / 'committed.zip'
    subprocess.run(['git', 'archive', '--format=zip', '-o', archive, 'HEAD'], cwd=ROOT, check=True)
    root = temp / 'install'
    with zipfile.ZipFile(archive) as bundle:
        bundle.extractall(root)
    data = root / '.tupa-cloud'
    require(not any((root / name).exists() for name in ('.env', 'node_modules', 'dist', '.tupa-cloud')),
            'Expected an unused source snapshot')
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'TMPDIR', 'LANG', 'PNPM_HOME') if k in os.environ}
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    # Version-manager shims may select a different runtime outside the checkout.
    # Resolve both installed executables here, before changing cwd or disabling
    # downloads. Expose only those two executables to the clean source snapshot.
    toolchain = temp / 'toolchain'
    toolchain.mkdir()
    paths = subprocess.check_output(
        ['pnpm', 'exec', 'node', '-p', 'JSON.stringify([process.execPath,process.env.npm_execpath])'],
        cwd=ROOT, env=env, timeout=30, stderr=subprocess.DEVNULL)
    node, pnpm = json.loads(paths)
    for name, path in [('node', node), ('pnpm', pnpm)]:
        require(path and Path(path).is_absolute() and os.access(path, os.X_OK),
                'Missing runtime in the prepared checkout')
        (toolchain / name).symlink_to(path)
    env['PATH'] = str(toolchain) + os.pathsep + env['PATH']
    env.update(PORT=str(port), CI='true', pnpm_config_offline='true',
               npm_config_offline='true', npm_config_registry='http://127.0.0.1:1/')
    api = Client(urlsplit(f'http://127.0.0.1:{port}'))

    def run(*args, ok=True, settings=env, stdin=''):
        result = subprocess.run(['node', *args], cwd=root, env=settings, input=stdin.encode(),
                                timeout=30, capture_output=True)
        require((result.returncode == 0) == ok, 'Unexpected installer or diagnostic result')
        return result.stdout

    start = ['scripts/start.mjs', 'local']
    plan = json.loads(run(*start, '--plan', '--json'))
    apply = ['node', *start, '--apply']
    require(plan['apply'] == apply and plan['origin'] == f'http://localhost:{port}'
            and plan['ai']['mode'] == 'off' and plan['objects']['driver'] == 'default', 'Invalid local plan')
    run(*start, '--apply', ok=False, settings=dict(env, TUPA_HOST='127.0.0.2'))
    require(not data.exists() and not (root / 'node_modules').exists(), 'Failed preflight modified installation')
    login = {'email': 'operator@example.test', 'password': secrets.token_hex(22)}
    with running(root, env, apply):
        run(*start, '--check')
        api.get('records', 401)
        api.post('auth/register', login, 403)
        key = (data / 'bootstrap').read_text().strip()
        require(bool(key) and not (data / 'bootstrap').stat().st_mode & 0o077, 'Unsafe bootstrap file')
        ticket = api.post('auth/setup', {'bootstrap': key}, 201)['ticket']
        setup = dict(login, bootstrap='setup_' + ticket)
        run('scripts/setup.mjs', stdin='operator@example.test\nshort\n', ok=False)
        created = run('scripts/setup.mjs', stdin=login['email'] + '\n' + login['password'] + '\n')
        require(login['password'].encode() not in created and key.encode() not in created, 'Setup printed a secret')
        run('scripts/setup.mjs')
        session = api.post('auth/login', login)
        api.post('auth/setup', {'bootstrap': key}, 409)
        api.post('auth/register', dict(setup, email='duplicate@example.test'), 403)
        owner = api.as_token(session['accessToken'])
        row = owner.create('tupa.note', {'title': '旅程', 'content': 'Installer smoke'})
    report = json.loads(run('scripts/tupa.mjs', 'doctor', '--agent', '--data', str(data)))
    require(report['ok'] is True and key not in str(report), 'Stopped installation check failed')
    with running(root, env, ['node', 'dist/server.mjs']):
        run(*start, '--check')
        owner = api.as_token(api.post('auth/login', login)['accessToken'])
        require(owner.get('records/' + row['id']) == row, 'Missing data after restart')
        api.get('records', 401)
    print('Local setup, private registration, offline diagnostics and restart passed.')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='tupa-install-') as location:
        exercise(Path(location))
