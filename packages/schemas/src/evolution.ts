import { z } from 'zod';
import { kind } from './index';

export const schemaSnapshot = z
  .array(
    z.strictObject({
      type: kind,
      schemaVersion: z.int().positive(),
      payload: z.record(z.string(), z.json()),
    }),
  )
  .max(128)
  .refine((rows) => new Set(rows.map((r) => r.type)).size === rows.length);
export type SchemaSnapshot = z.output<typeof schemaSnapshot>;
export interface SchemaChange {
  type: string;
  path: string;
  kind:
    | 'type_added'
    | 'type_removed'
    | 'version_changed'
    | 'optional_added'
    | 'field_removed'
    | 'required_added'
    | 'required_removed'
    | 'constraint_changed';
  level: 'review' | 'migration_required';
}
type Schema = Record<string, unknown>;

function object(value: unknown): value is Schema {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (!object(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, ordered(value[key])]),
  );
}
function equal(a: unknown, b: unknown) {
  return JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
}
function pointer(path: string, key: string) {
  return path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');
}

// Conservative structural review of catalog snapshots. No schema execution,
// reference resolution, data transformation or compatibility claims about refinements.
export function compareSchemas(previous: unknown, candidate: unknown): SchemaChange[] {
  const before = schemaSnapshot.parse(previous);
  const after = schemaSnapshot.parse(candidate);
  const old = new Map(before.map((s) => [s.type, s]));
  const next = new Map(after.map((s) => [s.type, s]));
  const changes: SchemaChange[] = [];
  for (const type of [...new Set([...old.keys(), ...next.keys()])].sort()) {
    function report(path: string, kind: SchemaChange['kind']) {
      changes.push({
        type,
        path,
        kind,
        level: ['optional_added', 'type_added', 'required_removed'].includes(kind)
          ? 'review'
          : 'migration_required',
      });
    }
    function walk(a: unknown, b: unknown, path: string) {
      if (equal(a, b)) return;
      if (!object(a) || !object(b)) {
        report(path, 'constraint_changed');
        return;
      }
      const required = (node: Schema) => {
        const keys = node.required ?? [];
        if (!Array.isArray(keys) || keys.some((k) => typeof k !== 'string'))
          throw Error('invalid_required');
        return new Set<string>(keys);
      };
      const first = required(a),
        second = required(b);
      for (const key of [...new Set([...first, ...second])].sort()) {
        if (first.has(key) !== second.has(key))
          report(pointer(path, key), second.has(key) ? 'required_added' : 'required_removed');
      }
      const left = a.properties ?? {},
        right = b.properties ?? {};
      if (!object(left) || !object(right)) throw Error('invalid_properties');
      for (const key of [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()) {
        const name = pointer(path, key);
        if (!Object.hasOwn(right, key)) report(name, 'field_removed');
        else if (!Object.hasOwn(left, key)) {
          if (!second.has(key)) report(name, 'optional_added');
        } else walk(left[key], right[key], name);
      }
      if ('items' in a || 'items' in b) walk(a.items, b.items, path + '/*');
      const other = (node: Schema) =>
        Object.fromEntries(
          Object.entries(node).filter(
            ([key]) => !['required', 'properties', 'items'].includes(key),
          ),
        );
      if (!equal(other(a), other(b))) report(path, 'constraint_changed');
    }
    const a = old.get(type),
      b = next.get(type);
    if (!a) report('', 'type_added');
    else if (!b) report('', 'type_removed');
    else if (a.schemaVersion !== b.schemaVersion) report('', 'version_changed');
    else walk(a.payload, b.payload, '');
  }
  return changes;
}
