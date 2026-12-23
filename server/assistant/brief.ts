import type { Item } from './wire';

const limits = [
  ...['additionalProperties', 'maxLength', 'minLength', 'minItems', 'maxItems'],
  ...['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'],
];
const isObject = (value: unknown): value is Item =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The same input in fewer words, for a model that pays for each of them at every step. What is left
 * out is still checked when the tool is called, and the model then hears what was wrong. A field
 * that comes up again, such as a place in several lists, is explained the first time only.
 */
export function brief(schema: Item): Item {
  const explained = new Set<string>();
  const shorten = (value: Item, name?: string): Item => {
    const { properties, items, anyOf, description, format, pattern, ...rest } = value;
    for (const limit of limits) delete rest[limit];
    const options = Array.isArray(anyOf) ? anyOf.filter(isObject) : [];
    const [first, ...others] = options.filter(({ type }) => type !== 'null');
    // "This or nothing" is one type with a second name.
    if (first && !others.length && typeof first.type === 'string' && !first.enum) {
      const { type, ...short } = shorten({ ...value, anyOf: undefined, ...first }, name);
      return { type: options.length > 1 ? [type, 'null'] : type, ...short };
    }
    const known = `${name}: ${String(description)}`;
    const isNew = description !== undefined && !explained.has(known);
    explained.add(known);
    return {
      ...rest,
      ...(isNew ? { description } : {}),
      ...(format
        ? { format }
        : typeof pattern === 'string' && pattern.length < 60
          ? { pattern }
          : {}),
      ...(options.length ? { anyOf: options.map((option) => shorten(option, name)) } : {}),
      ...(isObject(items) ? { items: shorten(items, name) } : {}),
      ...(isObject(properties)
        ? {
            properties: Object.fromEntries(
              Object.entries(properties).map(([key, field]) => [
                key,
                isObject(field) ? shorten(field, key) : field,
              ]),
            ),
          }
        : {}),
    };
  };
  return shorten(schema);
}

/** Positions are long, and only a map can use them. */
const unread = ['latitude', 'longitude'];

/** An answer of a tool without what says nothing. */
export function lean(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(lean);
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, field]) => {
      const isEmpty =
        field === null || field === '' || (Array.isArray(field) && field.length === 0);
      return isEmpty || unread.includes(key) ? [] : [[key, lean(field)]];
    }),
  );
}
