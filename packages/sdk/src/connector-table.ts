import { kind, payload, type Payload } from '@tupa/schemas';
import type { Connector } from './connector';

interface Column {
  column: string;
  as?: 'text' | 'number' | 'boolean' | 'json';
  omitEmpty?: boolean;
}

export interface TableMapping {
  type: string;
  key: string;
  revision?: string;
  fields: Record<string, string | Column>;
}

const notes: TableMapping = {
  type: 'tupa.note',
  key: 'uid',
  revision: 'revision',
  fields: { title: 'title', content: 'content' },
};

function name(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    !value ||
    value.trim() !== value ||
    Object.hasOwn(Object.prototype, value) ||
    value === 'prototype'
  )
    throw Error('invalid_column');
}

// Explicit mapping is the only path from file columns to cloud fields.
function mapping(config: TableMapping) {
  kind.parse(config.type);
  name(config.key);
  if (config.revision !== undefined) name(config.revision);
  if (
    !config.fields ||
    typeof config.fields !== 'object' ||
    Array.isArray(config.fields) ||
    Object.keys(config).some((k) => !['type', 'key', 'revision', 'fields'].includes(k))
  )
    throw Error('invalid_mapping');
  const fields = Object.entries(config.fields).map(([key, value]) => {
    name(key);
    const spec = typeof value === 'string' ? { column: value } : { ...value };
    name(spec.column);
    if (
      Object.keys(spec).some((k) => !['column', 'as', 'omitEmpty'].includes(k)) ||
      (spec.as !== undefined && !['text', 'number', 'boolean', 'json'].includes(spec.as)) ||
      (spec.omitEmpty !== undefined && typeof spec.omitEmpty !== 'boolean')
    )
      throw Error('invalid_mapping');
    return { key, ...spec };
  });
  if (!fields.length || fields.length > 128) throw Error('invalid_mapping');
  return fields;
}

// Strict CSV with doubled quotes and embedded CR/LF in quoted cells.
function csv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    value = '',
    quoted = false,
    closed = false;
  const cell = () => {
    if (row.length >= 1024) throw Error('too_many_columns');
    row.push(value);
    value = '';
    closed = false;
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[i + 1] === '"') {
        value += char;
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === ',') cell();
    else if (char === '\r' || char === '\n') {
      if (row.length || value || closed) {
        cell();
        rows.push(row);
        row = [];
      }
      if (char === '\r' && text[i + 1] === '\n') i++;
    } else if (closed) throw Error('invalid_csv');
    else if (char === '"') {
      if (value) throw Error('invalid_csv');
      quoted = true;
    } else value += char;
  }
  if (quoted) throw Error('invalid_csv');
  if (value || closed || row.length) {
    cell();
    rows.push(row);
  }
  const header = rows.shift();
  if (!header || new Set(header).size !== header.length) throw Error('invalid_csv_header');
  for (const key of header) name(key);
  return rows.map((r) => {
    if (r.length !== header.length) throw Error('invalid_csv_width');
    return Object.fromEntries(header.map((key, i) => [key, r[i]]));
  });
}

function convert(raw: unknown, column: Column): unknown {
  if (column.as === 'json') return typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (column.as === 'number') {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (
      typeof raw === 'string' &&
      /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?$/.test(raw) &&
      Number.isFinite(Number(raw))
    )
      return Number(raw);
    throw Error('invalid_number');
  }
  if (column.as === 'boolean') {
    if (raw === true || raw === 'true') return true;
    if (raw === false || raw === 'false') return false;
    throw Error('invalid_boolean');
  }
  if (typeof raw !== 'string') throw Error('invalid_text');
  return raw;
}

function revision(value: unknown) {
  if (value === undefined || value === '') return '';
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) value = String(value);
  if (typeof value !== 'string' || value.length > 256 || value.trim() !== value)
    throw Error('invalid_revision');
  return /^\d+$/.test(value) ? 'n:' + value.padStart(256, '0') : 's:' + value;
}

export function tableConnector(
  format: 'csv' | 'json',
  readText: () => Promise<string>,
  config: TableMapping = notes,
): Connector {
  if (format !== 'csv' && format !== 'json') throw Error('invalid_format');
  const columns = mapping(config);
  const { key, revision: rev, type } = config;
  return {
    kind: format + '.v1',
    type,
    fields: columns.map((c) => c.key),
    mapping: { key, revision: rev, columns: [...columns].sort((a, b) => (a.key < b.key ? -1 : 1)) },
    async read() {
      const text = (await readText()).replace(/^\uFEFF/, '');
      const rows: unknown = format === 'csv' ? csv(text) : JSON.parse(text);
      if (!Array.isArray(rows)) throw Error('invalid_rows');
      return rows.map((row: unknown) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('invalid_row');
        const data = row as Record<string, unknown>;
        const value = data[key];
        if (
          !Object.hasOwn(data, key) ||
          typeof value !== 'string' ||
          !value.trim() ||
          value !== value.trim()
        )
          throw Error('invalid_key');
        const result: Record<string, unknown> = {};
        for (const column of columns) {
          const raw = data[column.column];
          if (!Object.hasOwn(data, column.column)) throw Error('missing_column');
          if (column.omitEmpty && (raw === '' || raw === null)) continue;
          result[column.key] = convert(raw, column);
        }
        const patch: Payload = payload.parse(result);
        return {
          key: value.normalize('NFC'),
          revision: revision(rev ? data[rev] : undefined),
          payload: patch,
        };
      });
    },
  };
}
