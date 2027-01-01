/** A record that a note names. The note keeps only which one it is, and what it was called last. */
export interface Ref {
  type: string;
  zoneId: string;
  id: string;
}

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const address = `tupa:([a-z][\\w.-]*)/(${uuid})/(${uuid})`;
const whole = new RegExp(`^${address}$`);

/** The address in a Markdown link, such as `[Kyoto](tupa:tupa.trip/zone/id)`. */
export const addressOf = ({ type, zoneId, id }: Ref) => `tupa:${type}/${zoneId}/${id}`;

export function refFrom(href: string | null | undefined): Ref | undefined {
  const [, type, zoneId, id] = whole.exec(href ?? '') ?? [];
  return type && zoneId && id ? { type, zoneId, id } : undefined;
}

/** Every record that a text names, each once, in the order of the text. */
export function refsIn(content: string): Ref[] {
  const found = new Map<string, Ref>();
  for (const [, type, zoneId, id] of content.matchAll(new RegExp(`\\]\\(${address}\\)`, 'g')))
    if (!found.has(id!)) found.set(id!, { type: type!, zoneId: zoneId!, id: id! });
  return [...found.values()];
}
