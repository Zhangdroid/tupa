import { isDay, parseDay, type Yearly } from './calendar';

/** Someone in a file from the contacts of a phone. */
export interface Contact {
  name: string;
  birthday?: Yearly;
  phone?: string;
  email?: string;
  /** The picture, as the file holds it. */
  photo?: { type: string; data: string };
}

const unescape = (text: string) =>
  text.replace(/\\([nN,;:\\])/g, (_, sign: string) => (/n/i.test(sign) ? ' ' : sign)).trim();
/** Old phones write names as the bytes of UTF-8. */
const quoted = (text: string) => {
  const bytes = text
    .replace(/=\r?\n/g, '')
    .match(/=[0-9A-F]{2}|[^]/gi)
    ?.flatMap((part) =>
      part.length === 3
        ? [Number.parseInt(part.slice(1), 16)]
        : [...new TextEncoder().encode(part)],
    );
  return new TextDecoder().decode(new Uint8Array(bytes ?? []));
};

/** `1993-06-18`, `19930618`, `--0618` and `1604-06-18`, which an iPhone writes when nobody knows the year. */
export function readBirthday(value: string, params = ''): Yearly | undefined {
  const [, year = '', month, day] = /^(\d{4}|--)-?(\d\d)-?(\d\d)/.exec(value.trim()) ?? [];
  if (!month || !day) return undefined;
  const isUnknown = year === '--' || year === '1604' || params.includes(`YEAR=${year}`);
  return parseDay(`${isUnknown ? '-' : year}-${month}-${day}`);
}

/** Reads a vCard file of any version. A line that it does not know changes nothing. */
export function readContacts(file: string): Contact[] {
  // A long line goes on after a line break and a space, or after `=` in the old writing.
  const lines = file
    .replace(/\r\n?/g, '\n')
    .replace(/\n[ \t]/g, '')
    .replace(/^[^:\n]*QUOTED-PRINTABLE[^:\n]*:(?:.*=\n)+/gim, (line) => line.replace(/=\n/g, ''))
    .split('\n');
  const found: Contact[] = [];
  let one: (Contact & { parts?: string }) | undefined;
  for (const line of lines) {
    const at = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    if (at < 0) continue;
    const [head, raw] = [line.slice(0, at), line.slice(at + 1)];
    const [label = '', ...rest] = head.split(';');
    const params = rest.join(';').toUpperCase();
    // `item1.EMAIL` belongs to a label of the phone.
    const name = label.replace(/^.*\./, '').toUpperCase();
    const value = params.includes('QUOTED-PRINTABLE') ? quoted(raw) : raw;
    if (name === 'BEGIN') one = { name: '' };
    if (!one) continue;
    if (name === 'FN') one.name = unescape(value);
    else if (name === 'N') {
      const [family = '', given = ''] = value.split(/(?<!\\);/).map(unescape);
      const isEastern = /[\p{Script=Han}\p{Script=Hangul}]/u.test(family + given);
      one.parts = isEastern ? family + given : `${given} ${family}`.trim();
    } else if (name === 'BDAY') {
      const day = readBirthday(value, params);
      if (day) one.birthday = day;
    } else if (name === 'X-ALTBDAY') {
      // The lunar birthday of an iPhone. Its year counts from a cycle of its own, so only the day is read.
      const [, month, leap, day] = /(\d\d)(L?)-?(\d\d)$/.exec(value.trim()) ?? [];
      const lunar = { month: Number(month), day: Number(day), lunar: true };
      if (params.includes('CHINESE') && !leap && isDay(lunar)) one.birthday = lunar;
    } else if (name === 'TEL') one.phone ??= unescape(value).replace(/^tel:/i, '');
    else if (name === 'EMAIL') one.email ??= unescape(value);
    else if (name === 'PHOTO') {
      const [, linked, data] = /^data:([\w/+.-]+);base64,(.+)$/i.exec(value) ?? [];
      const kind = /TYPE=(JPE?G|PNG|WEBP)/.exec(params)?.[1];
      if (data) one.photo = { type: linked!, data };
      else if (/ENCODING=B/.test(params) && value)
        one.photo = {
          type: `image/${(kind ?? 'jpeg').toLowerCase().replace('jpg', 'jpeg')}`,
          data: value,
        };
    } else if (name === 'END') {
      const { parts = '', ...contact } = one;
      const known = contact.name || parts;
      if (known) found.push({ ...contact, name: known });
      one = undefined;
    }
  }
  return found;
}

/** The picture as a file. Nothing when it is broken. */
export function photoOf({ photo }: Contact) {
  if (!photo) return undefined;
  try {
    const bytes = Uint8Array.from(atob(photo.data.replace(/\s/g, '')), (one) => one.charCodeAt(0));
    return new Blob([bytes], { type: photo.type });
  } catch {
    return undefined;
  }
}

/** More than so many birthdays are no longer the people who matter, but a whole address book. */
export const closeOnes = 20;
export function firstChoice(contacts: readonly Contact[], isKnown: (contact: Contact) => boolean) {
  const some = contacts.filter((one) => one.birthday && !isKnown(one));
  return some.length <= closeOnes ? some : [];
}
