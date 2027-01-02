import { objectPlan } from '../server/storage/config.ts';
import { parseArgs } from 'node:util';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { plan, targets, select } from './start/targets.mjs';
import { environment } from '../server/runtime/environment.ts';
import { modelPlan, shortcuts, modelBindings } from '../server/ai/config.ts';
import { smallModel, smallModelQuestion } from '../server/ai/workers-ai-config.ts';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const fields = [...new Set(Object.values(targets).flatMap((t) => Object.keys(t.fields)))];
const usage =
  'node scripts/start.mjs [' +
  Object.keys(targets).join('|') +
  '] [target options] [--files default|s3|b2|ovh] [--ai shortcut] [--plan [--json] | --apply | --check]';
function execute(name, args, env = process.env) {
  const options = { stdio: 'inherit', env };
  // On Windows pnpm is a script, which only a shell can start. Our arguments need no quotes.
  const result =
    process.platform === 'win32' && name === 'pnpm'
      ? spawnSync([name, ...args].join(' '), { ...options, shell: true })
      : spawnSync(name, args, options);
  if (result.error?.code === 'ENOENT')
    throw Error('Install ' + name + ' before continuing. See docs/operate/setup.md.');
  if (result.status !== 0) throw Error(name + ' did not finish successfully.');
}
function install() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 24 || (major === 24 && minor < 11)) throw Error('Install Node.js 24.11 or later.');
  execute('pnpm', ['install', '--frozen-lockfile']);
}
async function verify(origin, retries) {
  const get = (path) =>
    fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(5000) });
  for (let i = 0; i <= retries; i++) {
    const health = await get('/health').catch(() => null);
    if (health?.ok && (await health.json().catch(() => null))?.service === 'tupa-cloud') {
      const response = await get('/v1/records');
      await response.body?.cancel();
      if (response.status !== 401)
        throw Error(
          'Unexpected response from the private records endpoint. Review access before adding data.',
        );
      console.log(
        'Verified Tupa at ' + origin + ' — health OK, anonymous records request rejected.',
      );
      return;
    }
    if (i < retries) await delay(1000);
  }
  throw Error('Tupa did not answer at ' + origin + '. Check the host and retry with --check.');
}
async function hasNoOwner(origin) {
  const setup = await fetch(origin + '/v1/auth/setup', { signal: AbortSignal.timeout(5000) })
    .then((response) => response.json())
    .catch(() => null);
  return setup?.open === true;
}
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries([...fields, 'ai', 'files'].map((name) => [name, { type: 'string' }])),
      plan: { type: 'boolean' },
      json: { type: 'boolean' },
      apply: { type: 'boolean' },
      check: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) return console.log(usage);
  if (
    positionals.length > 1 ||
    [values.apply, values.check, values.plan || values.json].filter(Boolean).length > 1
  )
    throw Error(usage);
  const target = positionals[0];
  const input = Object.fromEntries(
    fields.filter((f) => values[f] !== undefined).map((f) => [f, values[f]]),
  );
  if (!target && (values.apply || values.check || Object.keys(input).length)) throw Error(usage);
  const spec = plan(target, input);
  if (values.ai !== undefined) process.env.TUPA_AI = values.ai;
  if (values.files !== undefined) process.env.TUPA_OBJECTS = values.files;
  const env = environment();
  const ai = modelPlan(env);
  spec.objects = objectPlan(env);
  const external = spec.objects.driver !== 'default';
  if (target && external) {
    const service =
      spec.objects.driver === 'b2'
        ? 'Backblaze B2'
        : spec.objects.driver === 'ovh'
          ? 'OVHcloud'
          : 'S3';
    spec.storage =
      (target === 'cloudflare' ? 'D1' : 'SQLite') +
      ' and an existing private ' +
      service +
      ' bucket';
    spec.requires = spec.requires
      .filter((s) => s !== 'R2 enabled')
      .map((s) =>
        s.replace(
          'Workers Scripts Write, D1 Edit and Workers R2 Storage Write',
          'Workers Scripts Write and D1 Edit',
        ),
      )
      .concat(service + ' bucket access for object reads, writes and deletes');
    spec.changes = spec.changes.map((s) =>
      s.replace('Create D1 and R2', 'Create D1 and connect ' + service),
    );
    const { limitGB } = spec.objects;
    spec.cost = `The files are on your bill at ${service}, see docs/operate/file-stores.md. The rest: https://tupa.one/docs/cost`;
    spec.changes.push(
      'Keep at most ' + (limitGB ?? 1) + ' GB of files. Set TUPA_FILES_LIMIT_GB for more or less.',
    );
    if (spec.resources) delete spec.resources.bucket;
  }
  if (target === 'cloudflare') {
    const on = Boolean(smallModel(env));
    spec.smallModel = { question: smallModelQuestion, setting: 'TUPA_CLOUDFLARE_AI=on', on };
    if (on && spec.changes) spec.changes.push('Let Tupa use a small model at Cloudflare');
  }
  const blocked = !!target && ai.mode === 'local' && select(target).localAI === false;
  spec.ai = {
    ...ai,
    ...(blocked
      ? { error: 'This host cannot reach a local model. Use off or a remote service.' }
      : {}),
  };
  if (ai.mode === 'local' && target && !blocked) {
    spec.ai.requires = ['A running Ollama instance with the selected model installed'];
    if (target === 'nas')
      spec.changes.push(
        'Download and start the local Ollama container. Model weights require a separate pull.',
      );
  }
  if (!target) spec.ai.shortcuts = shortcuts.map(({ id }) => id);
  if (blocked || ai.missing.length || spec.objects.missing.length) delete spec.apply;
  if (spec.apply && values.files !== undefined) spec.apply.splice(-1, 0, '--files', values.files);
  if (spec.apply && values.ai !== undefined) spec.apply.splice(-1, 0, '--ai', ai.mode);
  if (values.json) return console.log(JSON.stringify(spec));
  if (!target)
    return console.log(
      usage +
        '\n' +
        Object.values(targets)
          .map((t) => t.title + ' — ' + t.purpose)
          .join('\n'),
    );
  if (spec.question) throw Error(spec.question + ' ' + spec.required.join(' '));
  const reachable = () => spec.origin.replace('http://localhost:', 'http://127.0.0.1:');
  if (values.check) {
    if (!spec.origin) throw Error('Give the whole address, such as ' + spec.address + '.');
    return verify(reachable(), 0);
  }
  console.log(
    [
      spec.title,
      spec.origin ?? spec.address,
      spec.storage,
      spec.exposure,
      'Cost — ' + spec.cost,
      ...spec.changes,
      'AI — ' + ai.mode,
    ].join('\n'),
  );
  if (spec.resources) console.log(JSON.stringify(spec.resources));
  if (spec.objects.missing.length) throw Error('Missing ' + spec.objects.missing.join(', '));
  if (blocked) throw Error(spec.ai.error);
  if (ai.missing.length)
    throw Error('Set ' + ai.missing.join(', ') + ' in .env or the process environment.');
  if (!values.apply) return console.log('To continue: ' + spec.apply.join(' '));
  const driver = select(target);
  // Find a wrong key or bucket before anything is created. A NAS may have nothing but Docker.
  if (external && target !== 'nas') {
    install();
    execute(process.execPath, ['scripts/ops/check-files.mjs']);
  }
  await driver.apply(spec, { install, execute, bindings: modelBindings(env) });
  const origin = reachable();
  await verify(origin, driver.retries ?? 4);
  await driver.settle?.(origin);
  if (driver.ownerArgs && (await hasNoOwner(origin))) {
    const setup = ['scripts/setup.mjs', ...driver.ownerArgs, '--link'];
    // A local server answers from this process, so do not block it.
    await once(spawn(process.execPath, setup, { stdio: 'inherit' }), 'close');
    console.log('The link belongs to the owner alone. For a new one: node ' + setup.join(' '));
  }
  if (driver.hint) console.log(driver.hint);
}
try {
  await main();
} catch (error) {
  const reason =
    error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? 'Unknown option. ' + usage : error.message;
  console.error(process.argv.includes('--json') ? JSON.stringify({ error: reason }) : reason);
  process.exit(1);
}
