// Installs Tupa on a stand-in for a Lightsail machine: node scripts/verify/aws-install.mjs
// The real AWS CLI talks to a small copy of the Lightsail API on this computer, and the machine is
// an Ubuntu container with systemd and SSH. It needs Docker, ssh, tar and the AWS CLI, and a build
// in dist. It never contacts AWS. The certificate comes from Caddy itself.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { plan } from '../start/targets.mjs';
import { awsSetup, provision } from '../start/aws.mjs';

process.chdir(fileURLToPath(new URL('../..', import.meta.url)));
const state = 'server/.aws/install.json';
if (existsSync(state)) throw Error('This checkout belongs to a real installation on AWS.');
if (!existsSync('dist/server.mjs')) throw Error('Run pnpm build and pnpm build:web first.');
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const box = 'tupa-aws-check';
const inside = (command, options = {}) =>
  execFileSync('docker', ['exec', '-i', box, 'bash', '-c', command], {
    encoding: 'utf8',
    ...options,
  });
const folder = mkdtempSync(join(tmpdir(), 'tupa-aws-check-'));
const address = 'tupa.example.com';
const calls = [];
let api;
try {
  // Behind a proxy that signs traffic itself, name its certificate so that downloads work.
  // Then the machine also shares the network of this computer, with ports 22, 80, 443 and 8787.
  const authority = process.env.TUPA_CHECK_CA;
  const proxy = process.env.HTTPS_PROXY ?? '';
  const onHost = Boolean(authority && proxy);
  writeFileSync(
    join(folder, 'Dockerfile'),
    `FROM ubuntu:24.04
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends systemd systemd-sysv openssh-server sudo curl ca-certificates iproute2 >/dev/null
RUN useradd -m -s /bin/bash ubuntu 2>/dev/null; echo 'ubuntu ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/ubuntu
RUN ssh-keygen -q -t ed25519 -N '' -f /root/ca && echo 'TrustedUserCAKeys /root/ca.pub' >> /etc/ssh/sshd_config
RUN mkdir -p /etc/caddy/site.d && echo 'tls internal' > /etc/caddy/site.d/check.caddy
RUN echo 'Defaults env_keep += "HTTPS_PROXY CURL_CA_BUNDLE"' >> /etc/sudoers.d/ubuntu
CMD ["/sbin/init"]
`,
  );
  docker('build', '-q', '--network', 'host', '-t', box, folder);
  spawnSync('docker', ['rm', '-f', box], { stdio: 'ignore' });
  docker(
    ...[
      'run',
      '-d',
      '--name',
      box,
      '--privileged',
      '--memory',
      process.env.TUPA_CHECK_MEMORY ?? '1g',
    ],
    ...['--tmpfs', '/run', '--tmpfs', '/tmp', '--cgroupns', 'host'],
    ...['-v', '/sys/fs/cgroup:/sys/fs/cgroup:rw', ...(onHost ? ['--network', 'host'] : []), box],
  );
  const ip = onHost
    ? '127.0.0.1'
    : docker('inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', box);
  if (authority) {
    docker('cp', authority, box + ':/etc/check-ca.pem');
    inside(
      `printf 'HTTPS_PROXY=%s\\nCURL_CA_BUNDLE=/etc/check-ca.pem\\n' '${proxy}' >> /etc/environment`,
    );
  }

  const machine = {};
  const missing = Symbol();
  const answers = {
    GetRegions: () => ({
      regions: [
        { name: 'us-west-2', availabilityZones: [{ zoneName: 'us-west-2a', state: 'available' }] },
      ],
    }),
    GetBundles: () => ({
      bundles: [
        {
          bundleId: 'ipv6',
          price: 5,
          ramSizeInGb: 1,
          publicIpv4AddressCount: 0,
          isActive: true,
          supportedPlatforms: ['LINUX_UNIX'],
        },
        {
          bundleId: 'micro_3_0',
          price: 7,
          ramSizeInGb: 1,
          publicIpv4AddressCount: 1,
          isActive: true,
          supportedPlatforms: ['LINUX_UNIX'],
        },
      ],
    }),
    GetInstance: () => (machine.instance ? { instance: machine.instance } : missing),
    CreateInstances(input) {
      assert.equal(input.bundleId, 'micro_3_0');
      machine.instance = { name: 'tupa', tags: input.tags, state: { name: 'running' } };
    },
    UpdateInstanceMetadataOptions(input) {
      machine.instance.metadataOptions = { httpTokens: input.httpTokens };
    },
    GetStaticIp: () => (machine.staticIp ? { staticIp: machine.staticIp } : missing),
    AllocateStaticIp() {
      machine.staticIp = { ipAddress: ip, isAttached: false };
    },
    AttachStaticIp(input) {
      Object.assign(machine.staticIp, { isAttached: true, attachedTo: input.instanceName });
    },
    PutInstancePublicPorts(input) {
      machine.ports = input.portInfos;
    },
    GetInstanceAccessDetails() {
      const path = '/root/user-' + calls.length;
      inside(
        `ssh-keygen -q -t ed25519 -N '' -f ${path} && ssh-keygen -q -s /root/ca -I check -n ubuntu -V +10m ${path}.pub`,
      );
      const [algorithm, publicKey] = inside('cat /etc/ssh/ssh_host_ed25519_key.pub').split(' ');
      return {
        accessDetails: {
          ipAddress: ip,
          username: 'ubuntu',
          privateKey: inside('cat ' + path),
          certKey: inside(`cat ${path}-cert.pub`),
          hostKeys: [{ algorithm, publicKey }],
        },
      };
    },
  };
  api = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const name = req.headers['x-amz-target'].split('.')[1];
    calls.push(name);
    const answer = answers[name]?.(JSON.parse(body));
    res.writeHead(answer === missing ? 400 : 200, { 'content-type': 'application/x-amz-json-1.1' });
    res.end(
      JSON.stringify(
        answer === missing ? { __type: 'NotFoundException', message: name } : (answer ?? {}),
      ),
    );
  }).listen(0, '127.0.0.1');
  await new Promise((done) => api.once('listening', done));

  // The API answers from this process, so its commands must not block it.
  const runner = (name, args, { input } = {}) =>
    new Promise((done, fail) => {
      const child = spawn(name, args, {
        stdio: [typeof input === 'number' ? input : 'pipe', 'pipe', 'pipe'],
        env: {
          PATH: process.env.PATH,
          HOME: folder,
          AWS_ACCESS_KEY_ID: 'check',
          AWS_SECRET_ACCESS_KEY: 'check',
          AWS_EC2_METADATA_DISABLED: 'true',
          AWS_ENDPOINT_URL_LIGHTSAIL: `http://127.0.0.1:${api.address().port}`,
        },
      });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', fail);
      child.on('close', (status) => done({ ok: status === 0, out, err }));
      if (typeof input === 'string') child.stdin.end(input);
    });
  // Caddy answers with its own certificate, which this check reads from the container.
  const get = (path) =>
    new Promise((done, fail) => {
      const ca = inside('cat /var/lib/caddy/caddy/pki/authorities/local/root.crt');
      request(
        { host: ip, servername: address, headers: { host: address }, path, ca },
        async (res) => {
          let text = '';
          for await (const chunk of res) text += chunk;
          done({ status: res.statusCode, text });
        },
      )
        .on('error', fail)
        .end();
    });
  const eventually = async (path) => {
    for (let i = 0; ; i++)
      try {
        return await get(path);
      } catch (error) {
        if (i === 20) throw error;
        await new Promise((done) => setTimeout(done, 500));
      }
  };

  // Changes the release after it arrives on the machine and before it is installed.
  const before = (command) => (name, args, more) =>
    runner(
      name,
      args.map((a) => a.replace('sudo bash', command + '; sudo bash')),
      more,
    );

  const spec = plan('aws', { region: 'us-west-2', address });
  const env = { TUPA_AI: 'openai', OPENAI_API_KEY: 'quote " dollar $ back \\ tick `' };
  const options = { runner, env, wait: () => new Promise((done) => setTimeout(done, 500)) };
  await assert.rejects(provision(spec, { ...options, lookup: async () => [] }), new RegExp(ip));
  assert.ok(!calls.includes('GetInstanceAccessDetails'));

  const install = { ...options, lookup: async () => [ip] };
  await provision(spec, install);
  assert.equal(calls.filter((c) => c === 'CreateInstances').length, 1);
  assert.deepEqual(machine.ports.at(-1).cidrListAliases, ['lightsail-connect']);
  assert.equal(JSON.parse((await eventually('/health')).text).service, 'tupa-cloud');
  assert.equal((await get('/v1/records')).status, 401);
  assert.equal((await get('/')).status, 200);
  const pid = inside('systemctl show tupa -p MainPID --value').trim();
  const running = inside(`tr '\\0' '\\n' < /proc/${pid}/environ`);
  assert.ok(running.includes('OPENAI_API_KEY=' + env.OPENAI_API_KEY + '\n'), 'exact secret');
  assert.ok(running.includes('TUPA_ORIGIN=https://' + address + '\n'));
  assert.equal(inside('stat -c %a /etc/tupa/env /etc/tupa/settings.json'), '600\n600\n');
  assert.match(inside("ss -ltnH 'sport = :8787'"), /127\.0\.0\.1:8787/);
  const setup = await awsSetup(runner);
  assert.equal(setup.origin, spec.origin);
  assert.match(setup.bootstrap, /^\S{20,}$/);
  console.log('Installed. Memory in use: ' + inside(`grep VmRSS /proc/${pid}/status`).trim());

  // An update keeps the data and the settings it does not name.
  inside('touch /var/lib/tupa/kept');
  const migrations = readdirSync('server/storage/migrations').sort();
  const next = String(Number(migrations.at(-1).slice(0, 4)) + 1).padStart(4, '0');
  await provision(spec, {
    ...install,
    env: {},
    runner: before(
      `echo 'CREATE TABLE check_only(id);' > "$d/server/storage/migrations/${next}_check.sql"`,
    ),
  });
  assert.match(inside('ls /var/backups/tupa'), /^pre-migration-/);
  inside('test -e /var/lib/tupa/kept && grep -q OPENAI_API_KEY /etc/tupa/env');
  assert.equal((await awsSetup(runner)).bootstrap, setup.bootstrap);
  assert.equal(calls.filter((c) => c === 'CreateInstances').length, 1);
  assert.equal(inside('ls /opt/tupa/releases | wc -l').trim(), '2');

  // A version that does not start gives way to the one before it.
  const kept = inside('readlink /opt/tupa/current');
  const broken = before('echo "process.exit(1)" > "$d/server.mjs"');
  await assert.rejects(provision(spec, { ...install, runner: broken }), /did not finish/);
  assert.equal(inside('readlink /opt/tupa/current'), kept);
  assert.equal(JSON.parse((await eventually('/health')).text).service, 'tupa-cloud');
  console.log('Installed, updated and rolled back on the stand-in machine.');
} finally {
  api?.close();
  if (!process.env.TUPA_CHECK_KEEP) spawnSync('docker', ['rm', '-f', box], { stdio: 'ignore' });
  rmSync(folder, { recursive: true, force: true });
  rmSync('server/.aws', { recursive: true, force: true });
}
