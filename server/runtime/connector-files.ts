import { lstat, open, readdir } from 'node:fs/promises';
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
export function fileConnector(format: string, path: string, mapping?: TableMapping): Connector {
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
      async read() {
        const result = [];
        for (const file of await files(path, '.md')) {
          const content = await readText(file);
          const key = basename(file).normalize('NFC');
          const title = content.match(/^#\s+([^\r\n]+)/m)?.[1]?.trim() || key.slice(0, -3);
          result.push({ key, revision: '', payload: { title, content } });
        }
        return result;
      },
    };
  if (format === 'eml')
    return {
      kind: 'eml.v1',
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
      async read() {
        const result = [];
        for (const file of await files(path, '.eml')) {
          const [item] = await parseMail(await readText(file));
          if (!item?.source) throw Error('missing_message_id');
          // An existing message ID with a different body is ambiguous, never replace it.
          result.push({ key: item.source, revision: 'immutable', payload: item.payload });
        }
        return result;
      },
    };
  throw Error('unknown_format');
}
