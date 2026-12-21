import { Temporal } from '@js-temporal/polyfill';
import { parse } from 'chrono-node/en';
import type { CloudRecord } from '@tupa/schemas';
import type { RecordTypeDeclaration } from '@tupa/schemas/apps';
import PostalMime from 'postal-mime';
import { parseImport } from '@tupa/schemas/import';

export const validZone = (s: string) => {
  try {
    Temporal.Now.zonedDateTimeISO(s);
    return true;
  } catch {
    return false;
  }
};
export function dayBounds(day: string, zone: string) {
  const date = Temporal.PlainDate.from(day);
  return [
    date.toZonedDateTime(zone).epochMilliseconds,
    date.add({ days: 1 }).toZonedDateTime(zone).epochMilliseconds,
  ] as const;
}
const relative = [
  ['day before yesterday', '前天'],
  ['yesterday', '昨天', '昨日'],
  ['today', '今天', '今日'],
  ['tomorrow', '明天', '明日'],
  ['day after tomorrow', '后天', '後天', '明後日'],
];
const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const calendarTerms =
  /(?<!\d)(\d{4})[-年](\d{1,2})[-月](\d{1,2})日?(?!\d)|\b(this|next|last) (monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|(本|这|這|上|下)(?:个|個)?(?:周|週|星期|礼拜|禮拜)([一二三四五六日天])|\b(?:day (?:after tomorrow|before yesterday)|today|yesterday|tomorrow)\b|明後日|前天|昨天|昨日|今天|今日|明天|明日|后天|後天/giu;
export function withoutCalendarTerms(q: string) {
  return q.normalize('NFKC').replace(calendarTerms, ' ').trim() || q;
}
// Use calendar arithmetic in the caller's timezone. A comparison or date
// range is a search, never a confident single-day answer.
export function dayFor(q: string, zone: string, now = Date.now()) {
  const date = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).toPlainDate();
  const days = new Set<string>();
  for (const match of q.normalize('NFKC').toLowerCase().matchAll(calendarTerms)) {
    const [text, year, month, day, week, weekday, zhWeek, zhDay] = match;
    if (year) {
      days.add(year + '-' + month!.padStart(2, '0') + '-' + day!.padStart(2, '0'));
    } else if (week || zhWeek) {
      const offset =
        week === 'next' || zhWeek === '下' ? 7 : week === 'last' || zhWeek === '上' ? -7 : 0;
      const index = weekday
        ? weekdays.indexOf(weekday)
        : '一二三四五六日'.indexOf(zhDay === '天' ? '日' : zhDay!);
      days.add(date.add({ days: offset + index + 1 - date.dayOfWeek }).toString());
    } else {
      const index = relative.findIndex((words) => words.includes(text!));
      if (index >= 0) days.add(date.add({ days: index - 2 }).toString());
    }
  }
  return days.size === 1 ? [...days][0] : undefined;
}
const string = (v: unknown) => (typeof v === 'string' ? v : '');
function instant(value: unknown) {
  try {
    return Temporal.Instant.from(string(value)).epochMilliseconds;
  } catch {
    return undefined;
  }
}
export const driving =
  /路考|驾照考试|考驾照|駕照考試|考駕照|driv(?:ing|e)[ -]test|behind.the.wheel|road[ -]test/i;
const appointment =
  /meet(?:ing)?|appointment|reservation|booking|schedule|interview|\bdmv\b|预约|預約|考试|会议|面试|航班|酒店/i;
function extractTime(text: string, zone: string, ref: number) {
  const dates = parse(text.slice(0, 8000), { instant: new Date(ref), timezone: 0 }).filter(
    ({ start: s }) =>
      s.isCertain('hour') && s.isCertain('day') && s.isCertain('month') && s.isCertain('year'),
  );
  if (dates.length !== 1) return;
  const { start: s, text: excerpt } = dates[0]!;
  try {
    const time = s.isCertain('timezoneOffset')
      ? s.date().getTime()
      : Temporal.ZonedDateTime.from(
          {
            timeZone: zone,
            year: s.get('year')!,
            month: s.get('month')!,
            day: s.get('day')!,
            hour: s.get('hour')!,
            minute: s.get('minute') ?? 0,
          },
          { disambiguation: 'reject' },
        ).epochMilliseconds;
    return { time, excerpt };
  } catch {
    return;
  }
}
interface Facts {
  changed: number;
  series?: string;
  start?: number | undefined;
  status?: string;
  event?: { drivingTest: boolean; source: string; evidence: string; timeZone: string };
}
export const eventTypes = ['tupa.email', 'tupa.event', 'tupa.booking', 'tupa.reminder'];
export function eventFacts(
  r: CloudRecord,
  defaultZone: string,
  declared?: RecordTypeDeclaration,
): Facts {
  const p = r.payload;
  const text = [p.subject, p.title, p.service, p.body, p.content, p.description]
    .map(string)
    .join('\n')
    .split(/^>|^On .+ wrote:|^---+\s*Original Message/im)[0]!
    .trim();
  const changed = instant(p.sentAt) ?? instant(p.modifiedAt) ?? Number(r.updatedAt.slice(0, 13));
  if (declared?.start) {
    // Trust only the field the app named. Never infer a time from its prose.
    const start = instant(p[declared.start]);
    if (start === undefined) return { changed };
    const zone = declared.timeZone ? string(p[declared.timeZone]) : '';
    return {
      changed,
      start,
      status: 'scheduled',
      event: {
        timeZone: zone && validZone(zone) ? zone : defaultZone,
        drivingTest: false,
        evidence: string(p[declared.start]),
        source: 'field',
      },
    };
  }
  if (!eventTypes.includes(r.type)) return { changed };
  const reminder = r.type === 'tupa.reminder' ? p.reminderV1 : undefined;
  if (
    reminder &&
    typeof reminder === 'object' &&
    !Array.isArray(reminder) &&
    (reminder.state === 'completed' || reminder.state === 'cancelled')
  )
    return { changed };
  const itinerary =
    r.type === 'tupa.booking' || r.type === 'tupa.event' ? p.itineraryV1 : undefined;
  const departure =
    itinerary && typeof itinerary === 'object' && !Array.isArray(itinerary)
      ? string(itinerary.timeZone)
      : '';
  const zone =
    [departure, string(p.timeZone)].find((value) => value && validZone(value)) ?? defaultZone;
  const id =
    string(p.eventUid) ||
    (r.type === 'tupa.event' ? r.source : '') ||
    string(p.confirmationId) ||
    text.match(
      /(?:confirmation|reservation|appointment)\s*(?:number|id|code|#|no\.)\s*[:#-]?\s*([a-z0-9-]{4,64})/i,
    )?.[1] ||
    string(p.threadId);
  if (r.type === 'tupa.email' && !id && !driving.test(text) && !appointment.test(text) && !p.start)
    return { changed };
  const statusText = string(p.status) || text.slice(0, 1000);
  const status = /\bcancel(?:led|ed|lation)\b|已取消/i.test(statusText)
    ? 'cancelled'
    : /\brescheduled\b|已改期/i.test(statusText)
      ? 'rescheduled'
      : 'scheduled';
  const structured = instant(p.start) ?? instant(p.due);
  const inferred = structured === undefined ? extractTime(text, zone, changed) : undefined;
  const start = structured ?? inferred?.time;
  const event = {
    timeZone: zone,
    drivingTest: driving.test(text),
    evidence: inferred?.excerpt ?? string(p.start ?? p.due),
    source: structured !== undefined ? 'field' : 'text',
  };
  return {
    changed,
    start,
    status,
    event,
    ...(id ? { series: id.toLowerCase().slice(0, 512) } : {}),
  };
}

export async function parseMail(content: string) {
  const email = await PostalMime.parse(content, { maxNestingDepth: 20, maxHeadersSize: 65536 });
  const from = email.from?.address || email.from?.name;
  if (!from) throw Error('missing_sender');
  let calendar = {};
  const invitation = email.attachments.find((a) => a.mimeType === 'text/calendar');
  if (invitation) {
    try {
      const data =
        typeof invitation.content === 'string'
          ? invitation.content
          : new TextDecoder().decode(invitation.content);
      const [item] = parseImport('ics', data);
      if (item)
        calendar = { ...item.payload, eventUid: item.payload.eventUid ?? item.source ?? '' };
    } catch {
      /* The original email remains searchable if the invitation is unsupported. */
    }
  }
  return [
    {
      type: 'tupa.email',
      ...(email.messageId ? { source: email.messageId } : {}),
      payload: {
        ...calendar,
        subject: email.subject ?? '',
        from,
        ...(email.references || email.inReplyTo || email.messageId
          ? { threadId: (email.references || email.inReplyTo || email.messageId)!.split(/\s+/)[0]! }
          : {}),
        body: email.text ?? email.html?.replace(/<[^>]+>/g, ' ') ?? '',
        ...(email.date ? { sentAt: email.date } : {}),
      },
    },
  ];
}
