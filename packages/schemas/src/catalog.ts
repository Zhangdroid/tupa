import { z } from 'zod';
import { kind, builtins, validate, type Payload } from './index';

// Extension schemas validate domain payloads. The original JSON survives a round trip untouched.
export function createCatalog(extensions: Readonly<Record<string, z.ZodType>> = {}) {
  const entries = new Map<string, z.ZodType>(Object.entries(builtins));
  for (const [name, schema] of Object.entries(extensions)) {
    kind.parse(name);
    if (name.startsWith('tupa.') || entries.has(name)) throw Error('reserved_record_type');
    entries.set(name, schema);
  }
  return {
    types: [...entries.keys()],
    describe(name: string) {
      const schema = entries.get(name);
      return schema
        ? { type: name, schemaVersion: 1, payload: z.toJSONSchema(schema, { io: 'input' }) }
        : undefined;
    },
    validate(name: string, fields: Payload) {
      validate(name, fields);
      if (!name.startsWith('tupa.')) entries.get(name)?.parse(fields);
    },
  };
}
export type RecordCatalog = ReturnType<typeof createCatalog>;
export const defaultCatalog = createCatalog();
