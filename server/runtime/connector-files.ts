import { lstat, open, opendir, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { extname, join, basename } from 'node:path';
import { parseImport } from '@tupa/schemas/import';
import {
  icsConnector,
  tableConnector,
  type TableMapping,
  type Connector,
} from '@tupa/sdk/connector';
import { parseMail } from '../memory/events';

async function readText(path: string) {
  const before = await lstat(path);
  if (!before.isFile() || before.nlink !== 1 || before.size > 16 * 1024 * 1024)
    throw Error('invalid_source_file');
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const info = await file.stat();
    if (info.dev !== before.dev || info.ino !== before.ino) throw Error('source_changed');
    const bytes = await file.readFile();
    const after = await file.stat();
    if (bytes.length !== before.size || after.mtimeMs !== before.mtimeMs)
      throw Error('source_changed');
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } finally {
    await file.close();
  }
}

async function files(path: string, extension: string) {
  const info = await lstat(path);
  if (info.isFile() && extname(path).toLowerCase() === extension) return [path];
  if (!info.isDirectory()) throw Error('invalid_source_directory');
  const names = (await readdir(path)).filter(
    (name) => !name.startsWith('.') && extname(name).toLowerCase() === extension,
  );
  return names.sort().map((name) => join(path, name));
}

// Select one format explicitly. Never recurse, follow symlinks or infer deletes.
export function fileConnector(
  format: string,
  path: string,
  mapping?: TableMapping,
  scheduled = false,
): Connector {
  if (format === 'csv' || format === 'json')
    return tableConnector(format, () => readText(path), mapping);
  if (mapping !== undefined) throw Error('unexpected_mapping');
  if (format === 'ics') return icsConnector(() => readText(path));
  if (format === 'vcard')
    return {
      kind: 'vcard.v1',
      type: 'tupa.contact',
      fields: ['name', 'email'],
      async read() {
        return parseImport('vcard', await readText(path)).map((item) => {
          if (!item.source) throw Error('missing_contact_uid');
          return { key: item.source, revision: '', payload: item.payload };
        });
      },
    };
  if (format === 'markdown')
    return {
      kind: 'markdown.v1',
      type: 'tupa.note',
      fields: ['title', 'content'],
      read: async () => markdown(await files(path, '.md')),
      ...(scheduled && {
        async page(after: string) {
          const names = new Map<string, string>();
          for (const file of await files(path, '.md')) {
            const key = basename(file).normalize('NFC');
            if (names.has(key)) throw Error('duplicate_source_key');
            names.set(key, file);
          }
          const keys = Array.from(names.keys())
            .filter((key) => key > after)
            .sort();
          const page = keys.slice(0, 16);
          const items = await markdown(page.map((key) => names.get(key)!));
          return { items, ...(keys.length > page.length && { next: page.at(-1)! }) };
        },
      }),
    };
  if (format === 'eml' || format === 'maildir')
    return {
      kind: format + '.v1',
      type: 'tupa.email',
      fields: [
        'subject',
        'from',
        'threadId',
        'body',
        'sentAt',
        'title',
        'start',
        'end',
        'eventUid',
        'modifiedAt',
        'description',
        'status',
      ],
      ...(format === 'maildir' ? { page: (after: string) => maildir(path, after) } : {}),
      async read() {
        if (format === 'maildir') {
          const page = await maildir(path, '');
          if (page.next) throw Error('connector_paging_required');
          return page.items;
        }
        return messages(await files(path, '.eml'));
      },
    };
  throw Error('unknown_format');
}

async function messages(paths: string[]) {
  const result = [];
  for (const file of paths) {
    const [item] = await parseMail(await readText(file));
    if (!item?.source) throw Error('missing_message_id');
    result.push({ key: item.source, revision: 'immutable', payload: item.payload });
  }
  return result;
}

// Bound parsed messages and name storage even in a mailbox with many entries.
// Never read tmp. Move/flag changes are reconciled by Message-ID on later passes.
async function maildir(root: string, after: string) {
  if (!(await lstat(root)).isDirectory()) throw Error('invalid_source_directory');
  const limit = 16;
  const names: string[] = [];
  for (const folder of ['cur', 'new']) {
    const dir = join(root, folder);
    if (!(await lstat(dir)).isDirectory()) throw Error('invalid_source_directory');
    for await (const entry of await opendir(dir)) {
      if (entry.name.startsWith('.')) continue;
      if (!entry.isFile()) throw Error('invalid_source_file');
      const name = folder + '/' + entry.name;
      if (name <= after || (names.length > limit && name >= names[limit]!)) continue;
      names.push(name);
      names.sort();
      if (names.length > limit + 1) names.pop();
    }
  }
  const items = await messages(names.slice(0, limit).map((name) => join(root, name)));
  return { items, ...(names.length > limit ? { next: names[limit - 1]! } : {}) };
}

async function markdown(paths: string[]) {
  const result = [];
  for (const file of paths) {
    const content = await readText(file);
    const key = basename(file).normalize('NFC');
    const title = content.match(/^#\s+([^\r\n]+)/m)?.[1]?.trim() || key.slice(0, -3);
    result.push({ key, revision: '', payload: { title, content } });
  }
  return result;
}
