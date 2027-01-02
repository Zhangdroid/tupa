import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { modelBindings } from '../../server/ai/config.ts';
import { environment } from '../../server/runtime/environment.ts';
import { objectBindings } from '../../server/storage/config.ts';
import { worldKeys } from '../../server/world/keys.ts';

// One machine with a fixed monthly price. SQLite and the files stay on its disk.
const machine = 'tupa';
const system = 'ubuntu_24_04';
const memory = 1;
// US dollars a month, from https://aws.amazon.com/lightsail/pricing/ on 2026-12-22.
// The installer reads the price again and stops if the machine costs more.
const price = 7;
const statePath = 'server/.aws/install.json';
const regionPattern = /^[a-z]{2}-[a-z]+-\d$/;
const addressPattern = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
// AWS and most browsers keep these for others, or no certificate exists for them.
const unusable = /\.(?:amazonaws|cloudfront|amazonlightsail)\.com$|\.(?:local|localhost|internal)$/;

async function run(name, args, { input } = {}) {
  const result = spawnSync(name, args, {
    encoding: 'utf8',
    stdio: [typeof input === 'number' ? input : 'pipe', 'pipe', 'pipe'],
    ...(typeof input === 'string' ? { input } : {}),
    timeout: 900_000,
    maxBuffer: 32 << 20,
    env: { ...process.env, AWS_PAGER: '', COPYFILE_DISABLE: '1' },
  });
  if (result.error?.code === 'ENOENT')
    throw Error(
      'Install ' + (name === 'aws' ? 'the AWS CLI 2.32 or later' : name) + ' before continuing.',
    );
  if (result.error) throw Error(name + ' did not finish. Run the same command again to continue.');
  return { ok: result.status === 0, out: result.stdout, err: result.stderr };
}

function client(region, runner) {
  return async (operation, args = {}, missing = false) => {
    const { ok, out, err } = await runner('aws', [
      'lightsail',
      operation,
      '--region',
      region,
      '--output',
      'json',
      '--cli-input-json',
      JSON.stringify(args),
    ]);
    if (ok) return out.trim() ? JSON.parse(out) : {};
    const code = /\((\w+)\)/.exec(err)?.[1];
    if (missing && code === 'NotFoundException') return null;
    if (
      /Unable to locate credentials|aws login|has expired/i.test(err) ||
      /^(?:UnrecognizedClient|Unauthenticated|ExpiredToken|InvalidSignature)/.test(code ?? '')
    )
      throw Error('Sign in to AWS with "aws login" and run the same command again.');
    throw Error(
      'AWS refused ' + operation + (code ? ' (' + code + ')' : '') + '. Nothing was deleted.',
    );
  };
}

function savedState(root = '.') {
  const file = join(root, statePath);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

/** Calls `use` with a way to run commands on the machine. The keys last minutes and are erased. */
async function connected(call, runner, use, { ip, wait = delay } = {}) {
  // The port is open only while this runs. Sign-in works with short-lived AWS keys alone.
  const web = [80, 443].map((port) => ({
    fromPort: port,
    toPort: port,
    protocol: 'tcp',
    cidrs: ['0.0.0.0/0'],
  }));
  const ssh = { fromPort: 22, toPort: 22, protocol: 'tcp' };
  const ports = (last) =>
    call('put-instance-public-ports', { instanceName: machine, portInfos: [...web, last] });
  const folder = mkdtempSync(join(tmpdir(), 'tupa-aws-'));
  try {
    await ports({ ...ssh, cidrs: ['0.0.0.0/0'] });
    let access, hosts;
    // AWS learns the identity of a new machine a little after it starts.
    for (let i = 0; !hosts?.length || (ip && access.ipAddress !== ip); i++) {
      if (i === 36)
        throw Error(
          'AWS does not know the new machine well enough yet. Run the same command again.',
        );
      if (i) await wait(5000);
      ({ accessDetails: access } = await call('get-instance-access-details', {
        instanceName: machine,
        protocol: 'ssh',
      }));
      hosts = (access.hostKeys ?? []).filter(
        (k) => /^[a-z0-9-]+$/.test(k.algorithm) && /^[A-Za-z0-9+/=]+$/.test(k.publicKey),
      );
    }
    const file = (name, text) => {
      writeFileSync(join(folder, name), text.trim() + '\n', { mode: 0o600 });
      return join(folder, name);
    };
    const key = file('key', access.privateKey);
    const certificate = file('key-cert.pub', access.certKey);
    const known = file(
      'known_hosts',
      hosts.map((k) => [access.ipAddress, k.algorithm, k.publicKey].join(' ')).join('\n'),
    );
    const options = {
      BatchMode: 'yes',
      IdentitiesOnly: 'yes',
      CertificateFile: certificate,
      UserKnownHostsFile: known,
      GlobalKnownHostsFile: 'none',
      StrictHostKeyChecking: 'yes',
      ConnectTimeout: '15',
      ServerAliveInterval: '15',
    };
    const target = [
      '-F',
      'none',
      '-i',
      key,
      ...Object.entries(options).flatMap(([k, v]) => ['-o', k + '=' + v]),
      access.username + '@' + access.ipAddress,
    ];
    return await use((command, input) => runner('ssh', [...target, command], { input }));
  } finally {
    rmSync(folder, { recursive: true, force: true });
    // The AWS console keeps its own way in.
    await ports({ ...ssh, cidrListAliases: ['lightsail-connect'] });
  }
}

async function packRelease(root, runner) {
  const folder = mkdtempSync(join(tmpdir(), 'tupa-release-'));
  const file = join(folder, 'release.tgz');
  const packed = await runner('tar', [
    '-czf',
    file,
    '-C',
    join(root, 'dist'),
    '.',
    '-C',
    '..',
    'server/storage/migrations',
    'scripts/start/aws-machine.sh',
  ]);
  if (!packed.ok) throw Error('Could not pack the built server.');
  return { file, remove: () => rmSync(folder, { recursive: true, force: true }) };
}

async function publicAddresses(address) {
  // Ask public servers, because a name that was just added may be cached nearby as missing.
  const read = async (resolver, method) => {
    try {
      return await resolver[method](address);
    } catch (error) {
      if (['ENODATA', 'ENOTFOUND', 'NOTFOUND', 'NODATA'].includes(error.code)) return [];
      throw error;
    }
  };
  const outside = new Resolver({ timeout: 3000, tries: 2 });
  outside.setServers(['1.1.1.1', '8.8.8.8']);
  for (const resolver of [outside, new Resolver({ timeout: 3000, tries: 2 })])
    try {
      return [...(await read(resolver, 'resolve4')), ...(await read(resolver, 'resolve6'))];
    } catch {}
  throw Error('Could not look up ' + address + '. Check the internet connection.');
}

export function serverSettings(spec, env) {
  const objects = objectBindings(env);
  const settings = {
    TUPA_ORIGIN: spec.origin,
    TUPA_CONNECT_PAGE: env.TUPA_CONNECT_PAGE || spec.origin + '/connect',
    TUPA_DATA: '/var/lib/tupa',
    TUPA_HOST: '127.0.0.1',
    TUPA_PLACE: 'aws',
    // The server can check a copy before a change of the database only if the files are local.
    TUPA_BACKUP_DIR: objects.TUPA_OBJECTS ? '' : '/var/backups/tupa',
    ...objects,
    ...modelBindings(env),
  };
  for (const key of [
    'TUPA_PEPPER',
    'TUPA_TIME_ZONE',
    'TUPA_MEMORY_MODELS',
    'TUPA_MEMORY_REMOTE',
    'TUPA_MEMORY_POLICY',
    'TUPA_MEMORY_TERMS',
    'TUPA_MEMORY_REGIONS',
    ...worldKeys,
  ])
    if (env[key]) settings[key] = env[key];
  return settings;
}

/** Creates what is missing and installs this checkout. Running it again continues or updates. */
export async function provision(
  spec,
  {
    runner = run,
    log = console.log,
    root = '.',
    env = environment(),
    lookup = publicAddresses,
    wait = delay,
  } = {},
) {
  const { region, address } = spec.resources;
  const settings = serverSettings(spec, env);
  const saved = savedState(root);
  if (saved && (saved.region !== region || saved.address !== address))
    throw Error(
      `This folder belongs to ${saved.address} in ${saved.region}. Use the same address and region, or a new folder for another server.`,
    );
  const call = client(region, runner);
  const { regions = [] } = await call('get-regions', { includeAvailabilityZones: true });
  const zone = regions
    .find((r) => r.name === region)
    ?.availabilityZones?.find((z) => z.state === 'available')?.zoneName;
  if (!zone) throw Error(region + ' has no Lightsail. Choose another region.');

  let { instance } = (await call('get-instance', { instanceName: machine }, true)) ?? {};
  if (instance && !instance.tags?.some((t) => t.key === 'tupa-address' && t.value === address))
    throw Error(
      `A machine named "${machine}" that is not for ${address} already exists in ${region}. Nothing was changed.`,
    );
  if (!instance) {
    const { bundles = [] } = await call('get-bundles');
    const bundle = bundles
      .filter(
        (b) =>
          b.isActive &&
          b.ramSizeInGb === memory &&
          b.publicIpv4AddressCount !== 0 &&
          b.supportedPlatforms?.includes('LINUX_UNIX') &&
          !b.supportedAppCategories?.length,
      )
      .sort((a, b) => a.price - b.price)[0];
    if (!bundle) throw Error('AWS offers no machine of the planned size in ' + region + '.');
    if (bundle.price > price)
      throw Error(
        `The machine now costs $${bundle.price} a month in ${region}, more than the planned $${price}. Nothing was created.`,
      );
    await call('create-instances', {
      instanceNames: [machine],
      availabilityZone: zone,
      blueprintId: system,
      bundleId: bundle.bundleId,
      ipAddressType: 'ipv4',
      tags: [{ key: 'tupa-address', value: address }],
      addOns: [{ addOnType: 'AutoSnapshot' }],
    });
    log(`Created the machine "${machine}" in ${region} for $${bundle.price} a month.`);
  }
  mkdirSync(join(root, 'server/.aws'), { recursive: true, mode: 0o700 });
  writeFileSync(join(root, statePath), JSON.stringify({ region, address }), { mode: 0o600 });

  for (let i = 0; instance?.state?.name !== 'running'; i++) {
    if (instance && !['pending', undefined].includes(instance.state?.name))
      throw Error('The machine is ' + instance.state.name + '. Start it in the Lightsail console.');
    if (i === 60) throw Error('The machine is slow to start. Run the same command again.');
    await wait(5000);
    ({ instance } = await call('get-instance', { instanceName: machine }));
  }
  // Programs on the machine cannot read its AWS identity with a plain request.
  if (instance.metadataOptions?.httpTokens !== 'required')
    await call('update-instance-metadata-options', {
      instanceName: machine,
      httpTokens: 'required',
    });

  const staticIpName = machine + '-address';
  let { staticIp } = (await call('get-static-ip', { staticIpName }, true)) ?? {};
  if (!staticIp) {
    await call('allocate-static-ip', { staticIpName });
    ({ staticIp } = await call('get-static-ip', { staticIpName }));
  }
  if (staticIp.isAttached && staticIp.attachedTo !== machine)
    throw Error(`The address "${staticIpName}" belongs to another machine. Nothing was changed.`);
  if (!staticIp.isAttached) await call('attach-static-ip', { staticIpName, instanceName: machine });

  const ip = staticIp.ipAddress;
  const found = await lookup(address);
  if (found.length !== 1 || found[0] !== ip)
    throw Error(
      `The machine is ready. One step is left before the installation: at the service that manages ${address}, ` +
        `add an A record for it with the value ${ip}, and remove other A and AAAA records of that name. ` +
        `At Cloudflare, choose "DNS only". Then run the same command again. ` +
        (found.length ? `It points to ${found.join(', ')} now.` : 'It points nowhere now.'),
    );

  const commit = await runner('git', ['-C', root, 'rev-parse', '--short=12', 'HEAD']);
  const release = (commit.ok ? commit.out.trim() : 'local') + '-' + randomBytes(4).toString('hex');
  const pack = await packRelease(root, runner);
  try {
    await connected(
      call,
      runner,
      async (ssh) => {
        // A new machine answers a little after AWS calls it running.
        for (let i = 0; !(await ssh('true')).ok; i++) {
          if (i === 24) throw Error('The machine does not answer. Run the same command again.');
          await wait(5000);
        }
        log('Sending the server to the machine. This can take a few minutes.');
        const file = openSync(pack.file, 'r');
        try {
          if (!(await ssh('umask 077 && cat > tupa-release.tgz', file)).ok)
            throw Error('Could not send the server. Run the same command again.');
        } finally {
          closeSync(file);
        }
        const result = await ssh(
          'set -e; d=$(mktemp -d); trap \'rm -rf "$d" tupa-release.tgz\' EXIT; ' +
            'tar -xzf tupa-release.tgz -C "$d"; ' +
            `sudo bash "$d/scripts/start/aws-machine.sh" ${address} ${release}`,
          JSON.stringify(settings),
        );
        const said = (result.out + result.err).trim();
        if (said) log(said);
        if (!result.ok) throw Error('The machine did not finish the installation.');
      },
      { ip, wait },
    );
  } finally {
    pack.remove();
  }
}

/** Reads the key for the first account. The caller must not print it. */
export async function awsSetup(runner = run) {
  const saved = savedState();
  if (!saved) throw Error('Install Tupa on AWS from this folder first.');
  const result = await connected(client(saved.region, runner), runner, (ssh) =>
    ssh('sudo cat /var/lib/tupa/bootstrap'),
  );
  if (!result.ok) throw Error('Could not read the setup key from the machine.');
  return { origin: 'https://' + saved.address, bootstrap: result.out.trim() };
}

export const aws = {
  version: 1,
  id: 'aws',
  localAI: false,
  about: {
    title: 'AWS',
    purpose: 'Create one small machine with a fixed monthly price in your AWS account.',
    cost: 'You pay AWS about $8 a month before tax, from the first day. See https://tupa.one/docs/cost',
    requires: [
      'Node.js 24.11+',
      'pnpm 12.30.1',
      'AWS CLI 2.32+, signed in with "aws login"',
      'ssh and tar',
      'A hostname whose DNS you can change',
    ],
    storage: 'SQLite and files on the disk of the machine, with a daily snapshot',
    exposure: 'Public HTTPS application with closed registration. AWS charges every month.',
    changes: [
      'Install locked dependencies and build on this computer',
      `Create a Lightsail machine with ${memory} GB of memory for at most $${price} a month before tax`,
      'Keep seven daily snapshots, at $0.05 a month for each GB they hold',
      'Reserve a fixed IP address, free while the machine exists',
      'Install Node.js, Caddy and Tupa, and get an HTTPS certificate',
    ],
  },
  fields: {
    region: {
      question: 'Which AWS region is closest to you?',
      example: 'us-west-2',
    },
    address: {
      question: 'Which hostname that you own should Tupa have?',
      example: 'tupa.example.com',
    },
  },
  plan({ region, address }) {
    if (!regionPattern.test(region)) throw Error('Use an AWS region such as us-west-2.');
    if (!addressPattern.test(address) || unusable.test(address))
      throw Error('Use a hostname you own, such as tupa.example.com, without a scheme or path.');
    return {
      origin: 'https://' + address,
      resources: { region, address, machine, staticIp: machine + '-address' },
      monthly: { currency: 'USD', machine: price, snapshotPerGB: 0.05, checked: '2026-12-22' },
    };
  },
  async apply(spec, { install, execute }) {
    install();
    execute(process.execPath, ['scripts/build.mjs']);
    execute(process.execPath, ['scripts/build-web.mjs']);
    await provision(spec);
  },
  ownerArgs: ['--aws'],
  // The first certificate can take a minute.
  retries: 90,
};
