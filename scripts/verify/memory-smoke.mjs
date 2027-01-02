import { scannedPdf } from './fixtures/scanned-pdf.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { randomBytes, createHash } from 'node:crypto';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const dir = mkdtempSync(join(tmpdir(), 'tupa-memory-'));
const bootstrap = randomBytes(32).toString('hex');
let child;
try {
  cpSync('server/storage/migrations', join(dir, 'server/storage/migrations'), { recursive: true });
  const image = readFileSync('scripts/verify/fixtures/landmark.png');
  const pdf = process.argv.includes('--pdf');
  const video = process.argv.includes('--video');
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = String(probe.address().port);
  probe.close();
  await once(probe, 'close');
  child = spawn(process.execPath, [resolve('dist/server.mjs')], {
    cwd: dir,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      TMPDIR: process.env.TMPDIR,
      TUPA_DATA: dir,
      PORT: port,
      TUPA_BOOTSTRAP: bootstrap,
      TUPA_AI: 'off',
      TUPA_MEMORY_MODELS: 'auto',
      TUPA_PDF_OCR: pdf ? '1' : '',
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      TEMP: dir,
      TMP: dir,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await once(child.stdout, 'data', { signal: AbortSignal.timeout(30000) });
  let token;
  async function api(path, body, method = 'POST') {
    const res = await fetch('http://127.0.0.1:' + port + '/v1/' + path, {
      method,
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: Buffer.isBuffer(body) ? body : body ? JSON.stringify(body) : undefined,
    });
    assert.ok(res.ok, path + ' ' + res.status);
    return res.headers.get('content-type')?.includes('json') ? res.json() : null;
  }
  token = (
    await api('auth/register', {
      email: 'test@example.test',
      password: randomBytes(32).toString('hex'),
      bootstrap,
    })
  ).accessToken;
  for (const [type, data] of [
    ['photo', image],
    ...(pdf ? [['document', scannedPdf(image)]] : []),
    ...(video ? [['video', readFileSync('scripts/verify/fixtures/landmark.mp4')]] : []),
  ]) {
    const assetId = createHash('sha256').update(data).digest('hex');
    await api('assets/' + assetId, data, 'PUT');
    await api('records', {
      type: 'tupa.' + type,
      payload: {
        assetId,
        ...(type === 'document' ? { mime: 'application/pdf', title: 'Paper' } : {}),
      },
    });
  }
  await api('records', {
    type: 'tupa.note',
    payload: { title: 'Journal', content: 'An airplane flight and a hotel booking' },
  });
  const mail = await api('import', {
    format: 'eml',
    content: [
      'From: Harbor <ferry@example.test>',
      'Subject: Boarding instructions',
      'Message-ID: <ticket@example.test>',
      'Date: Fri, 18 Dec 2026 09:00:00 -0800',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Show code cobaltjetty at the gate.',
    ].join('\r\n'),
  });
  const message = mail.items[0].id;
  for (let i = 0; i < 90; i++) {
    const info = await api('memory/status', null, 'GET');
    if (info.indexed === 3 + Number(video) + Number(pdf) && info.pending === 0) break;
    assert.ok(i < 89, 'Timed out waiting for the background index');
    await delay(1000);
  }
  const lookup = () => api('memory/search', { q: 'cobaltjetty' });
  const hit = (await lookup()).items.find((item) => item.recordId === message);
  assert.ok(hit?.excerpt.includes('cobaltjetty'), 'Missing message body');
  await api('records/' + message, null, 'DELETE');
  assert.equal((await lookup()).items.length, 0, 'Stale message after deletion');
  console.log('Email import, background search and deletion passed.');
  const results = await api('memory/search', { q: '旧金山' });
  assert.ok(
    results.items.some(
      (item) => item.anchor === 'image:ocr' && item.excerpt.includes('San Francisco'),
    ),
  );
  if (pdf) {
    const doc = results.items.find((item) => item.anchor === 'pdf:1:ocr:0');
    assert.ok(doc?.excerpt.includes('San Francisco'), 'Missing local PDF OCR');
    assert.equal(doc.page, 1);
    assert.deepEqual(doc.metadata.ocrPages, [1]);
    assert.equal(doc.evidence[0].ref.method, 'ocr');
    console.log('Page-specific PDF OCR passed.');
  }
  if (video)
    assert.ok(
      results.items.some(
        (item) => item.anchor === 'frame:0:ocr' && item.excerpt.includes('Golden Gate'),
      ),
    );
  console.log('HTTP, background jobs and portable offline OCR passed. Video enabled:', video);
} finally {
  if (child && child.exitCode === null) {
    child.kill();
    await once(child, 'exit', { signal: AbortSignal.timeout(30000) });
  }
  rmSync(dir, { recursive: true, force: true });
}
