import { createHash } from 'node:crypto';
import { mkdir, open, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const epoch = Date.UTC(2024, 0, 1);
function settings({ groups = 100, seed = 42, format = 'archive' } = {}) {
  if (
    !Number.isSafeInteger(groups) ||
    groups < 1 ||
    groups > 1_000_000 ||
    !Number.isSafeInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    !['archive', 'sync'].includes(format)
  )
    throw Error('invalid_synthetic_options');
  return { groups, seed, format };
}

// Fixed synthetic UUIDv7 namespaces for records, operations, zone and device.
// Repeating a seed recreates exactly the same identities, including prefixes.
function uuid(seed, index, category) {
  const time = (epoch + index).toString(16).padStart(12, '0');
  return (
    time.slice(0, 8) +
    '-' +
    time.slice(8) +
    '-700' +
    category +
    '-8000-' +
    seed.toString(16).padStart(12, '0')
  );
}
function* rows({ groups, seed }) {
  let index = 0;
  const device = uuid(seed, 0, 3);
  function row(type, patch) {
    const n = ++index;
    return {
      id: uuid(seed, n, 0),
      op: uuid(seed, n, 1),
      type: 'tupa.' + type,
      clock: epoch + n + '-000000-' + device,
      source: 'synthetic:v1:' + seed + ':' + n,
      patch,
    };
  }
  function edge(kind, from, to) {
    return row('relation', {
      kind: 'tupa.entity.v1.' + kind,
      from: from.id,
      to: to.id,
      origin: 'import',
    });
  }
  const members = ['Reader', 'Host', 'Visitor'].map((name) => row('participant', { name }));
  yield* members;
  const shelf = row('collection', { title: 'Field guides' });
  const hub = row('place', { name: 'Meeting point' });
  const club = row('organization', { name: 'Walking club' });
  yield shelf;
  yield hub;
  yield club;
  for (let i = 0; i < groups; i++) {
    const day = new Date(epoch + ((seed + i) % 365) * 86400000).toISOString().slice(0, 10);
    const start = day + 'T09:00:00Z';
    const label = seed + '-' + i;
    const member = members[i % 3].id;
    const payer = members[(i + 1) % 3].id;
    const person = row('person', {
      name: 'Author ' + label,
      entityV1: {
        aliases: [i % 8 === 1 ? '  GUIDE   ' + (i - 1) : 'Guide ' + i],
      },
    });
    const place = row('place', { name: 'Garden ' + label });
    const book = row('book', { title: 'Guide ' + label });
    const note = row('note', {
      title: 'Notes ' + label,
      content: 'Field report ' + label + ' from the garden walk.',
      occurredAt: start,
    });
    const trip = row('trip', {
      title: 'Trip ' + label,
      tripV1: { startDay: day, currency: 'EUR' },
    });
    const event = row('event', { title: 'Walk ' + label, start });
    const booking = row('booking', {
      title: 'Ticket ' + label,
      start,
      itineraryV1: { kind: 'stop', timeZone: 'UTC' },
    });
    const task = row('task', { title: 'Review ' + label, done: i % 2 === 0 });
    yield person;
    yield place;
    yield book;
    yield note;
    yield trip;
    yield event;
    yield booking;
    yield task;
    yield row('visit', {
      visit: {
        participantId: member,
        placeId: i % 2 === 0 ? hub.id : place.id,
        day,
        selected: i % 5 !== 0,
      },
    });
    yield row('highlight', {
      highlight: {
        participantId: member,
        bookId: book.id,
        excerpt: 'Passage ' + label,
        page: 1 + (i % 300),
        selected: i % 5 !== 0,
      },
    });
    const minor = 100 + ((i + seed) % 5000);
    const currency = i % 2 === 0 ? 'EUR' : 'JPY';
    const purchase = row('purchase', {
      purchase: {
        title: 'Lunch ' + label,
        day,
        currency,
        payer,
        totalMinor: 2 * minor,
        shares: [
          { participant: member, minor },
          { participant: payer, minor },
        ],
      },
    });
    yield purchase;
    const repayment = { purchaseId: purchase.id, from: member, to: payer, day, currency, minor };
    const payment = row('repayment', { repayment });
    yield payment;
    if (i % 7 === 0)
      yield row('repaymentReversal', { reversal: { ...repayment, repaymentId: payment.id } });
    yield edge('cites', note, book);
    yield edge('author', book, person);
    yield edge('followUp', task, note);
    yield edge('itinerary', trip, event);
    yield edge('itinerary', trip, booking);
    yield edge('attendee', event, person);
    yield edge('venue', event, place);
    yield edge('organizer', event, club);
    yield edge('mentions', note, person);
    yield edge('collectionMember', shelf, book);
    yield edge('mentions', note, hub);
  }
}

// One item per POST /v1/sync body, including stable operation IDs.
export function* syntheticBatches(options) {
  let operations = [];
  for (const item of rows(settings(options))) {
    operations.push(item);
    if (operations.length === 10) {
      yield { operations };
      operations = [];
    }
  }
  if (operations.length) yield { operations };
}

function* records(options, zoneId) {
  const updatedBy = uuid(options.seed, 0, 3);
  let index = 0;
  for (const { id, type, source, clock, patch } of rows(options)) {
    yield {
      id,
      zoneId,
      type,
      source,
      schemaVersion: 1,
      createdAt: new Date(epoch + ++index).toISOString(),
      updatedAt: clock,
      updatedBy,
      deleted: false,
      payload: patch,
      clocks: Object.fromEntries(Object.keys(patch).map((field) => ['p:' + field, clock])),
    };
  }
}

export async function generateSynthetic(directory, options) {
  const config = settings(options);
  const { seed, format } = config;
  const zoneId = uuid(seed, 0, 2);
  const sync = format === 'sync';
  await mkdir(directory, { mode: 0o700 });
  if (!sync) await mkdir(join(directory, 'assets'), { mode: 0o700 });
  const hash = createHash('sha256');
  const file = await open(join(directory, sync ? 'sync.ndjson' : 'records.ndjson'), 'wx', 0o600);
  let count = 0;
  try {
    let buffer = '';
    for (const row of sync ? syntheticBatches(config) : records(config, zoneId)) {
      const line = JSON.stringify(row) + '\n';
      hash.update(line);
      count += sync ? row.operations.length : 1;
      buffer += line;
      if (buffer.length >= 262144) {
        await file.writeFile(buffer);
        buffer = '';
      }
    }
    if (buffer) await file.writeFile(buffer);
  } finally {
    await file.close();
  }
  const sha256 = hash.digest('hex');
  if (!sync) {
    const manifest = {
      format: 'tupa.cloud.archive',
      version: 1,
      zoneId,
      exportedAt: new Date(epoch + count).toISOString(),
      cursor: count,
      records: { count, sha256 },
      assets: [],
    };
    await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
  }
  return { version: 1, ...config, count, sha256 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: {
        groups: { type: 'string', default: '100' },
        seed: { type: 'string', default: '42' },
        format: { type: 'string', default: 'archive' },
      },
    });
    if (positionals.length !== 1 || ![values.groups, values.seed].every((n) => /^\d+$/.test(n)))
      throw Error();
    console.log(
      JSON.stringify(
        await generateSynthetic(positionals[0], {
          groups: Number(values.groups),
          seed: Number(values.seed),
          format: values.format,
        }),
      ),
    );
  } catch {
    console.error(
      'Use a new directory: node scripts/verify/synthetic-data.mjs DIRECTORY [--groups 100] [--seed 42] [--format archive|sync]',
    );
    process.exitCode = 1;
  }
}
