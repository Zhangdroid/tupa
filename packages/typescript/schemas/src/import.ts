import type { Payload } from './index';

export interface ImportItem {
  type: string;
  payload: Payload;
  source?: string;
}

const clean = (value: string) => value.trim();
const unescapeText = (value: string) => value.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

function dateValue(value: string): string {
  const raw = value.trim();
  let date: Date;
  if (/^\d{8}$/.test(raw))
    date = new Date(`${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T00:00:00.000Z`);
  else if (/^\d{8}T\d{6}Z$/.test(raw))
    date = new Date(
      `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T${raw.slice(9, 11)}:${raw.slice(11, 13)}:${raw.slice(13, 15)}Z`,
    );
  else if (/^\d{8}T\d{6}$/.test(raw))
    throw new Error('Floating calendar date-times are unsupported');
  else throw new Error('Malformed date');
  if (Number.isNaN(date.getTime())) throw new Error('Malformed date');
  return date.toISOString();
}

function jsonItems(content: string): ImportItem[] {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    throw new Error('Malformed JSON import');
  }
  const records = Array.isArray(value) ? value : [value];
  return records.map((record) => {
    if (!record || typeof record !== 'object' || Array.isArray(record))
      throw new Error('Malformed JSON record');
    const row = record as Record<string, unknown>;
    const type =
      typeof row.type === 'string'
        ? row.type
        : typeof row.kind === 'string'
          ? row.kind
          : 'tupa.note';
    const payload =
      row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
        ? row.payload
        : row;
    return {
      type: type.includes('.') ? type : `tupa.${type}`,
      payload: payload as Payload,
      ...(typeof row.uid === 'string'
        ? { source: row.uid }
        : typeof row.source === 'string'
          ? { source: row.source }
          : {}),
    };
  });
}

function markdownItems(content: string): ImportItem[] {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const items: ImportItem[] = [];
  let title = '';
  let body: string[] = [];
  const flush = () => {
    if (title || body.length)
      items.push({
        type: 'tupa.note',
        payload: { title: title || 'Imported note', content: body.join('\n') },
      });
    title = '';
    body = [];
  };
  for (const line of lines) {
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    const task = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+)$/);
    if (heading) {
      flush();
      title = clean(heading[1] ?? '');
    } else if (task) {
      flush();
      items.push({
        type: 'tupa.task',
        payload: { title: clean(task[2] ?? ''), done: (task[1] ?? '').toLowerCase() === 'x' },
      });
    } else body.push(line);
  }
  flush();
  return items;
}

function unfold(content: string): string[] {
  return content
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .reduce<string[]>((lines, line) => {
      if (/^[ \t]/.test(line) && lines.length) lines[lines.length - 1] += line.slice(1);
      else lines.push(line);
      return lines;
    }, []);
}

function property(line: string): [string, string] | undefined {
  const i = line.indexOf(':');
  if (i < 1) return undefined;
  return [line.slice(0, i).split(';')[0]!.toUpperCase(), unescapeText(line.slice(i + 1))];
}

function icsItems(content: string): ImportItem[] {
  const lines = unfold(content);
  if (!lines.some((line) => line.toUpperCase() === 'BEGIN:VCALENDAR'))
    throw new Error('Malformed calendar import');
  const items: ImportItem[] = [];
  let event: Record<string, string> | undefined;
  for (const line of lines) {
    if (line.toUpperCase() === 'BEGIN:VEVENT') {
      if (event) throw new Error('Malformed calendar event');
      event = {};
    } else if (line.toUpperCase() === 'END:VEVENT') {
      if (!event || !event.DTSTART || !event.SUMMARY) throw new Error('Malformed calendar event');
      const start = dateValue(event.DTSTART);
      items.push({
        type: 'tupa.event',
        payload: {
          title: event.SUMMARY,
          start,
          ...(event.UID && event.SEQUENCE && event.SEQUENCE !== '0' ? { eventUid: event.UID } : {}),
          ...(event.STATUS ? { status: event.STATUS } : {}),
          ...(event.DTSTAMP ? { modifiedAt: dateValue(event.DTSTAMP) } : {}),
          ...(event.DTEND ? { end: dateValue(event.DTEND) } : {}),
          ...(event.DESCRIPTION ? { description: event.DESCRIPTION } : {}),
        },
        ...(event.UID
          ? {
              source:
                event.UID + (event.SEQUENCE && event.SEQUENCE !== '0' ? '#' + event.SEQUENCE : ''),
            }
          : {}),
      });
      event = undefined;
    } else if (event) {
      if (/^(DTSTART|DTEND);[^:]*TZID=/i.test(line))
        throw new Error('Calendar timezone parameters are unsupported');
      const p = property(line);
      if (p) event[p[0]] = p[1];
    }
  }
  if (event) throw new Error('Malformed calendar event');
  return items;
}

function vcardItems(content: string): ImportItem[] {
  const lines = unfold(content);
  if (!lines.some((line) => line.toUpperCase() === 'BEGIN:VCARD'))
    throw new Error('Malformed contact import');
  const items: ImportItem[] = [];
  let card: Record<string, string> | undefined;
  for (const line of lines) {
    if (line.toUpperCase() === 'BEGIN:VCARD') {
      if (card) throw new Error('Malformed contact');
      card = {};
    } else if (line.toUpperCase() === 'END:VCARD') {
      if (!card) throw new Error('Malformed contact');
      const name = card.FN || card.N?.split(';').filter(Boolean).reverse().join(' ') || card.EMAIL;
      if (!name) throw new Error('Contact has no name');
      items.push({
        type: 'tupa.contact',
        payload: { name, ...(card.EMAIL ? { email: card.EMAIL } : {}) },
        ...(card.UID ? { source: card.UID } : {}),
      });
      card = undefined;
    } else if (card) {
      const p = property(line);
      if (p) card[p[0]] = p[1];
    }
  }
  if (card) throw new Error('Malformed contact');
  return items;
}

export function parseImport(format: string, content: string): ImportItem[] {
  if (typeof content !== 'string' || !content.trim()) throw new Error('Import content is empty');
  switch (format.toLowerCase()) {
    case 'markdown':
    case 'md':
      return markdownItems(content);
    case 'json':
      return jsonItems(content);
    case 'ics':
    case 'ical':
    case 'icalendar':
      return icsItems(content);
    case 'vcard':
    case 'vcf':
      return vcardItems(content);
    default:
      throw new Error(`Unsupported import format: ${format}`);
  }
}
