// Exercise the real SDK against an isolated, local HTTP fixture.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

const data = await mkdtemp(join(tmpdir(), 'tupa-sdk-'));
let calls = 0;
const stub = createServer(async (req, res) => {
  let content = '';
  for await (const chunk of req) content += chunk;
  const body = JSON.parse(content);
  assert.equal(req.url, '/v1/chat/completions');
  assert.equal(body.model, 'fixture/model');
  assert.equal(body.messages.at(-1).content, 'test');
  calls++;
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      id: 'local',
      object: 'chat.completion',
      created: 1,
      model: body.model,
      choices: [
        {
          index: 0,
          finish_reason: 'stop',
          message: { role: 'assistant', content: 'fixture response' },
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
    }),
  );
}).listen(0, '127.0.0.1');
await once(stub, 'listening');
const endpoint = 'http://127.0.0.1:' + stub.address().port + '/v1/chat/completions';
const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = String(probe.address().port);
probe.close();
await once(probe, 'close');
const base = 'http://127.0.0.1:' + port;
const env = {
  ...process.env,
  PORT: port,
  TUPA_HOST: '127.0.0.1',
  TUPA_DATA: data,
  TUPA_ORIGIN: 'http://localhost:' + port,
  TUPA_AI: 'custom',
  TUPA_MODEL_CREDENTIALS: '{}',
  TUPA_GUEST_PORT: '',
  TUPA_REGISTRATION: 'closed',
  TUPA_BOOTSTRAP: '',
  TUPA_EXTENSION: 'examples/vercel-ai-sdk/index.mjs',
  TUPA_MODELS: JSON.stringify([
    {
      version: 1,
      id: 'test',
      model: 'fixture/model',
      protocol: 'sdk-chat',
      endpoint,
      tasks: ['chat'],
    },
  ]),
};
const server = spawn(
  process.execPath,
  process.argv.includes('--wizard')
    ? ['scripts/start.mjs', 'local', '--apply']
    : ['dist/server.mjs'],
  { stdio: 'inherit', env },
);
try {
  let ok = false;
  for (let n = 0; n < 240; n++) {
    if (server.exitCode !== null) throw Error('Server failed to start');
    if ((await fetch(base + '/health').catch(() => null))?.ok) {
      ok = true;
      break;
    }
    await delay(500);
  }
  assert.ok(ok);
  const check = spawn(process.execPath, ['scripts/start.mjs', 'local', '--check'], {
    env,
    stdio: 'inherit',
  });
  assert.equal((await once(check, 'exit'))[0], 0);
  const post = async (path, body, token) => {
    const res = await fetch(base + '/v1/' + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(body),
    });
    assert.ok(res.ok, path + ' failed with ' + res.status);
    return res.json();
  };
  const { ticket } = await post('auth/setup', {
    bootstrap: await readFile(join(data, 'bootstrap'), 'utf8'),
  });
  const login = await post('auth/register', {
    email: 'sdk@example.test',
    password: randomBytes(32).toString('hex'),
    bootstrap: 'setup_' + ticket,
  });
  const response = await post(
    'ai/invoke',
    {
      version: 1,
      model: 'test',
      task: 'chat',
      input: { messages: [{ role: 'user', content: 'test' }], maxTokens: 10 },
    },
    login.accessToken,
  );
  assert.equal(response.output.text, 'fixture response');
  assert.equal(calls, 1);
  console.log('Node extension, owner setup and SDK fixture passed.');
} finally {
  stub.close();
  if (server.exitCode === null) {
    server.kill('SIGTERM');
    await once(server, 'exit');
  }
  await rm(data, { force: true, recursive: true });
}
