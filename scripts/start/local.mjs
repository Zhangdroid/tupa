import { environment } from '../../server/runtime/environment.ts';
export const local = {
  version: 1,
  id: 'local',
  about: {
    title: 'This computer',
    purpose: 'Try Tupa on this machine. Close the process to stop it.',
    cost: 'Free',
    requires: ['Node.js 24.11+', 'pnpm 12.30.1'],
    storage: 'SQLite and files under .tupa-cloud (or TUPA_DATA)',
    exposure: 'Loopback only',
    changes: ['Install locked dependencies', 'Build and start Node.js in the foreground'],
  },
  plan() {
    const env = environment();
    const port = Number(env.PORT || 8787);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT');
    return { origin: 'http://localhost:' + port };
  },
  async apply(spec, { install, execute }) {
    const env = environment();
    if (
      env.TUPA_REGISTRATION === 'open' ||
      env.TUPA_GUEST_PORT ||
      (env.TUPA_HOST && env.TUPA_HOST !== '127.0.0.1') ||
      (env.TUPA_ORIGIN && env.TUPA_ORIGIN !== spec.origin)
    ) {
      throw Error(
        'For custom network or registration settings, use pnpm cloud:dev. The local wizard only binds to loopback.',
      );
    }
    install();
    execute(process.execPath, ['scripts/build.mjs']);
    execute(process.execPath, ['scripts/build-web.mjs']);
    await import('../../dist/server.mjs');
  },
  ownerArgs: [],
  hint: 'Keep this terminal open. Press Ctrl+C to stop Tupa.',
};
