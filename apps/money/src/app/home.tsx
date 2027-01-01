import { useNavigate } from '@tanstack/react-router';
import { useSheets } from '@tupa/app-web/form';
import { useSettling } from '@tupa/app-web/moment';
import { HomePage } from '@tupa/app-web/home';
import { useDays, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { fractionDigits } from '@tupa/app-web/money';
import { Empty } from '@tupa/app-web/parts';
import { useSnapshot } from '@tupa/app-web/records';
import { saveFile } from '@tupa/app-web/save-file';
import { SceneSlot } from '@tupa/app-web/scene';
import { SettingsSheet } from '@tupa/app-web/settings';
import {
  Button,
  enterPart,
  Ground,
  Grow,
  Icon,
  IconButton,
  leavePart,
  RollingNumber,
  SearchField,
  toast,
  Words,
} from '@tupa/controls';
import { Heap } from '@tupa/scenes/heap';
import { numberFormat } from '@tupa/schemas/formats';
import { useDeferredValue, useMemo, type ReactNode, useRef, useState } from 'react';
import {
  type Brief,
  briefOf,
  briefOfKind,
  lastMonths,
  monthIn,
  monthsOfKind,
  roomOf,
} from '../core/brief';
import {
  addMonths,
  byDay,
  byKind,
  byMonth,
  kinds,
  type Line,
  monthOf,
  search,
  sumOf,
} from '../core/model';
import { tableOf } from '../core/table';
import { type Book, kindIcons, useBook, useWords } from './book';
import { EntryForm } from './entry-form';
import { LimitForm } from './limit-form';
import { TripSheet } from './trip-sheet';

export interface Look {
  /** The month, such as 2026-12. Without it, this one. */
  m?: string | undefined;
  /** What the list is narrowed to. */
  kind?: Line['kind'] | undefined;
  q?: string | undefined;
}
export const allKinds = [...kinds, 'trip'] as const;

export function Home({ look }: { look: Look }) {
  const t = useTranslations('home');
  const show = useSheets();
  const book = useBook();
  const has = book.lines.length > 0;
  // On a new device everything is still on the server. Only after asking it is an empty page true.
  const { sync } = useSnapshot();
  const [asked, setAsked] = useState(false);
  if (!asked && (has || sync !== 'syncing')) setAsked(true);
  return (
    <HomePage
      title={has ? t('title') : undefined}
      door={asked && !has}
      onSettings={() => show((sheet) => <SettingsSheet {...sheet} />)}
    >
      {has ? (
        <Months book={book} look={look} />
      ) : asked ? (
        <div className="none">
          <SceneSlot scene="arch" />
          <div data-quiet>
            <h1 className="t-title">{t('empty')}</h1>
            <p>{t('emptyBody')}</p>
            <Button variant="primary" onClick={() => show((sheet) => <EntryForm {...sheet} />)}>
              {t('first')}
            </Button>
          </div>
        </div>
      ) : null}
    </HomePage>
  );
}

function Months({ book, look }: { book: Book; look: Look }) {
  const navigate = useNavigate();
  const { lines, today } = book;
  const now = monthOf(today);
  const first = monthOf(lines.at(-1)!.day);
  const month = look.m && look.m >= first && look.m < now ? look.m : now;
  const words = useRef<HTMLDivElement>(null);
  const go = (next: Look, moves = false) => {
    const turn = () =>
      void navigate({
        to: '/',
        search: { ...look, ...next },
        ...{ replace: true, resetScroll: false, viewTransition: false },
      });
    if (!moves) return turn();
    const parts = () => words.current!.querySelectorAll<HTMLElement>('[data-turns]');
    void leavePart(parts()).then(() => {
      turn();
      requestAnimationFrame(() => enterPart(parts(), (next.m ?? now) > month ? 'forward' : 'back'));
    });
  };
  return (
    <div ref={words}>
      <Top
        book={book}
        month={month}
        first={first}
        onMonth={(m) => go({ m: m === now ? undefined : m, kind: undefined, q: undefined }, true)}
      />
      <Below book={book} month={month} look={look} onLook={go} />
    </div>
  );
}

function Top({
  book,
  month,
  first,
  onMonth,
}: {
  book: Book;
  month: string;
  first: string;
  onMonth: (month: string) => void;
}) {
  const t = useTranslations('home');
  const words = useWords();
  const region = useRegion();
  const show = useSheets();
  const { lines, today, currency, rateOf, limit } = book;
  const now = monthOf(today);
  const isNow = month === now;
  const seen = useMemo(() => {
    const all = monthIn(lines, month, today);
    const sums = { today, limit, currency, rateOf };
    const coming = sumOf(all.coming, currency, rateOf).minor;
    const months = lastMonths(lines, month, sums);
    const next = sumOf(monthIn(lines, now, today).coming, currency, rateOf).minor;
    return {
      ...{ coming, months, room: roomOf(months, next, sums) },
      spent: sumOf(all.spent, currency, rateOf),
      brief: briefOf(lines, all, sums),
      before: sumOf(monthIn(lines, addMonths(now, -1), today).spent, currency, rateOf).minor,
    };
  }, [lines, month, now, today, limit, currency, rateOf]);
  const { spent, coming, brief, room, months } = seen;
  const [grains, setGrains] = useState(0);
  const share = (minor: number) => Math.min(1, minor / room);
  const written = words.money(spent.minor, currency);
  // The digits are large, and the sign of the currency and the cents step back.
  const parts = useMemo(() => {
    const digits = fractionDigits(currency);
    const all = numberFormat(region, {
      ...{ style: 'currency', currency, currencyDisplay: 'narrowSymbol' },
      ...(spent.minor % 10 ** digits === 0 && { minimumFractionDigits: 0 }),
    }).formatToParts(spent.minor / 10 ** digits);
    const from = all.findIndex(({ type }) => type === 'integer');
    const to = all.findLastIndex(({ type }) => type === 'integer') + 1;
    const join = (some: typeof all) => some.map(({ value }) => value).join('');
    return { before: join(all.slice(0, from)), after: join(all.slice(to)) };
  }, [spent.minor, currency, region]);
  const whole = Math.floor(spent.minor / 10 ** fractionDigits(currency));
  const grouped = (value: number) => numberFormat(region, {}).format(value);
  const length = grouped(whole).length + (parts.before.length + parts.after.length) * 0.42;
  return (
    <section className="m-top" aria-label={words.month(month)}>
      <div className="m-month">
        <IconButton
          icon="left"
          label={t('before')}
          disabled={month <= first}
          onClick={() => onMonth(addMonths(month, -1))}
        />
        <h2 className="t-heading" data-turns>
          {words.month(month)}
        </h2>
        <IconButton
          icon="right"
          label={t('after')}
          disabled={isNow}
          onClick={() => onMonth(addMonths(month, 1))}
        />
        <Button onClick={() => show((sheet) => <LimitForm {...sheet} usual={seen.before} />)}>
          {limit ? t('limit', { amount: words.money(limit.minor, limit.currency) }) : t('setLimit')}
        </Button>
      </div>
      <div className="m-spent">
        <p className="m-number" style={{ '--n': length } as object}>
          <span className="a-unseen">{t('spent', { amount: written })}</span>
          <strong aria-hidden="true">
            {parts.before && <em>{parts.before}</em>}
            <RollingNumber value={whole} format={grouped} />
            {parts.after && <em>{parts.after}</em>}
          </strong>
          {!book.busy &&
            spent.others.map(([from, minor]) => (
              <span key={from} className="m-other">
                {t('plus', { amount: words.money(minor, from) })}
              </span>
            ))}
        </p>
        <Grow>
          <p className="t-lead" data-turns>
            <Sentence brief={brief} currency={currency} />
          </p>
        </Grow>
      </div>
      <Bars months={months} month={month} currency={currency} onMonth={onMonth} />
      <Heap
        className="m-arch"
        real={share(spent.minor)}
        shown={share(spent.minor + coming)}
        onGrains={setGrains}
      />
      <Ground light="var(--m-door)" />
      <p className="m-grain t-small">
        {grains > 0 &&
          t(limit ? 'grainLimit' : 'grain', {
            room: words.money(room, currency),
            amount: words.money(Math.max(1, Math.round(room / grains)), currency),
          })}
      </p>
    </section>
  );
}

const Sentence = (props: { brief: Brief; currency: string }) => (
  <Words of={useSentence(props.brief, props.currency)} />
);

/** The one sentence that says whether it is a lot. */
function useSentence(brief: Brief, currency: string) {
  const t = useTranslations('brief');
  const words = useWords();
  switch (brief.say) {
    case 'left':
      return t(brief.days > 1 ? 'left' : 'leftToday', {
        amount: words.money(brief.minor, currency),
        day: words.money(brief.perDay, currency),
      });
    case 'over':
    case 'under':
      return t(brief.say, { amount: words.money(brief.minor, currency) });
    case 'less':
    case 'more':
    case 'same': {
      const amount = brief.say === 'same' ? '' : words.money(brief.minor, currency);
      const said = t(`${brief.say}${brief.past ? 'Past' : ''}`, {
        ...{ amount, month: words.month(brief.month) },
      });
      if (!brief.apart) return said;
      // Chinese and Japanese put no space between the parts of a sentence.
      const apart = t('apart');
      return `${apart}${/[，、]$/.test(apart) ? '' : ' '}${said}`;
    }
    case 'count':
      return t('count', { count: brief.count });
    default:
      return t('nothing');
  }
}

/** The last months as bars on the ground. Each is a button that opens its month. */
function Bars({
  months,
  month,
  currency,
  onMonth,
}: {
  /** `then` is what had been spent by this day of an older month. */
  months: { month: string; minor: number; then?: number }[];
  month: string;
  currency: string;
  onMonth: (month: string) => void;
}) {
  const words = useWords();
  if (months.length < 2) return <i />;
  const most = Math.max(...months.map(({ minor }) => minor), 1);
  return (
    <ol className="m-bars">
      {months.map(({ month: one, minor, then }) => (
        <li key={one}>
          <button
            type="button"
            aria-pressed={one === month}
            aria-label={`${words.month(one)}, ${words.money(minor, currency)}`}
            onClick={() => one !== month && onMonth(one)}
          >
            <small>{words.moneyShort(minor, currency)}</small>
            <i
              style={{ '--share': minor / most, '--then': (then ?? 0) / (minor || 1) } as object}
              data-then={then === undefined ? undefined : ''}
            />
            <span>{words.monthShort(one)}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** So many categories stand there before someone asks for all of them. */
const firstKinds = 6;
/** So many lines are drawn before someone asks for more. */
const step = 80;

function Below({
  book,
  month,
  look,
  onLook,
}: {
  book: Book;
  month: string;
  look: Look;
  onLook: (next: Look) => void;
}) {
  const t = useTranslations('list');
  const common = useTranslations('common');
  const heads = useTranslations('form');
  const days = useDays();
  const words = useWords();
  const { lines, today, currency, rateOf } = book;
  const q = useDeferredValue(look.q ?? '').trim();
  const list = useRef<HTMLElement>(null);
  const kinds = useRef<HTMLUListElement>(null);
  const { groups, spent, coming } = useMemo(() => {
    const { spent, coming } = monthIn(lines, month, today);
    return { groups: byKind(spent, currency, rateOf), spent, coming };
  }, [lines, month, today, currency, rateOf]);
  // Another month has other kinds, and the ones in both of them find their new place.
  useSettling(kinds, 'li', groups.length > 0);
  const [isWhole, setWhole] = useState(false);
  // It stays when someone looks at a month without it.
  const kind = lines.some((line) => line.kind === look.kind) ? look.kind : undefined;
  const overTime = useMemo(() => {
    if (!kind) return undefined;
    const sums = { today, currency, rateOf };
    return {
      brief: briefOfKind(lines, kind, month, sums),
      months: monthsOfKind(lines, kind, month, sums),
    };
  }, [lines, kind, month, today, currency, rateOf]);
  const isShort = groups.length > firstKinds + 1 && !isWhole;
  const shown = isShort
    ? groups.filter((group, index) => index < firstKinds || group.kind === kind)
    : groups;
  const most = groups[0]?.sum.minor || 1;

  const found = useMemo(
    () =>
      q
        ? search(
            lines.filter(({ day }) => day <= today),
            q,
            words.kind,
          )
        : [],
    [q, lines, today, words],
  );
  const [drawn, setDrawn] = useState({ of: '', count: step });
  const about = `${month} ${kind} ${q}`;
  const count = drawn.of === about ? drawn.count : step;
  const some = q ? found : kind ? spent.filter((line) => line.kind === kind) : spent;
  const cut = some.slice(0, count);
  const sum = (part: readonly Line[]) => {
    const { minor, others } = sumOf(part, currency, rateOf);
    return [
      ...(minor || !others.length ? [words.money(minor, currency)] : []),
      ...others.map(([from, amount]) => words.money(amount, from)),
    ].join(' + ');
  };
  const keep = () => {
    const table = tableOf(
      some,
      {
        ...{ day: heads('day'), name: heads('name'), kind: heads('kind') },
        ...{ amount: heads('amount'), currency: heads('currency'), trip: words.kind('trip') },
      },
      words.kind,
    );
    const about = q || [words.month(month), kind && words.kind(kind)].filter(Boolean).join(' ');
    saveFile(new Blob([table], { type: 'text/csv' }), `${about}.csv`);
    toast(common('saved'));
  };
  const choose = (next: Line['kind']) => {
    onLook({ kind: next === kind ? undefined : next, q: undefined });
    // On a phone the list lies below, so whoever chooses is brought to it.
    const top = list.current!.getBoundingClientRect().top;
    if (next !== kind && top > innerHeight * 0.7)
      list.current!.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return (
    <div className="m-below">
      {groups.length > 0 && (
        <section className="m-where" aria-labelledby="m-where">
          <h2 className="t-heading" id="m-where">
            {t('where')}
          </h2>
          <Grow>
            <ul ref={kinds}>
              {shown.map(({ kind: one, sum: { minor, others } }) => (
                <li key={one}>
                  <button type="button" aria-pressed={one === kind} onClick={() => choose(one)}>
                    <Icon name={kindIcons[one]} />
                    <span>{words.kind(one)}</span>
                    <b>
                      {minor || !others.length
                        ? words.money(minor, currency)
                        : words.money(others[0]![1], others[0]![0])}
                    </b>
                    <i style={{ '--share': minor / most } as object} />
                  </button>
                </li>
              ))}
            </ul>
            {(isShort || isWhole) && groups.length > firstKinds + 1 && (
              <button
                type="button"
                className="m-more"
                aria-expanded={!isShort}
                onClick={() => setWhole(isShort)}
              >
                {isShort ? t('more', { count: groups.length - shown.length }) : t('less')}
                <Icon name="down" />
              </button>
            )}
          </Grow>
        </section>
      )}
      <section className="m-list" ref={list} aria-label={t('title')}>
        <SearchField
          label={t('search')}
          clearLabel={t('clear')}
          value={look.q ?? ''}
          onValueChange={(q) => onLook({ q: q || undefined, kind: undefined })}
        />
        <Grow>
          {(q || kind) && (
            <div className="m-found">
              {kind && !q && (
                <Button onClick={() => onLook({ kind: undefined })}>
                  <Icon name="left" />
                  {t('all')}
                </Button>
              )}
              <h2 className="t-heading">
                {q ? t('found', { count: found.length }) : words.kind(kind!)}
                {kind && !q && <small>{words.month(month)}</small>}
              </h2>
              {some.length > 0 && <b>{sum(some)}</b>}
              {!q && overTime?.brief && (
                <p>
                  <Sentence brief={overTime.brief} currency={currency} />
                </p>
              )}
              {!q && overTime && (
                <Bars
                  months={overTime.months}
                  month={month}
                  currency={currency}
                  onMonth={(m) => onLook({ m: m === monthOf(today) ? undefined : m })}
                />
              )}
            </div>
          )}
          {q ? (
            found.length ? (
              byMonth(cut).map(({ month, lines }) => (
                <Part
                  key={month}
                  title={words.month(month)}
                  sum={sum(found.filter(({ day }) => monthOf(day) === month))}
                >
                  {lines.map((line) => (
                    <Row key={line.key} book={book} line={line} day={days.short(line.day)} />
                  ))}
                </Part>
              ))
            ) : (
              <Empty title={t('nothing')} body={t('nothingBody')} />
            )
          ) : (
            <>
              {!kind && coming.length > 0 && (
                <Part title={t('coming')} sum={sum(coming)} quiet>
                  {coming.map((line) => (
                    <Row key={line.key} book={book} line={line} day={days.short(line.day)} />
                  ))}
                </Part>
              )}
              {kind && (
                <ul className="m-flat">
                  {cut.map((line) => (
                    <Row
                      key={line.key}
                      book={book}
                      line={line}
                      day={days.relative(line.day) ?? days.short(line.day)}
                    />
                  ))}
                </ul>
              )}
              {byDay(kind ? [] : cut).map(({ day, lines }) => (
                <Part
                  key={day}
                  title={days.relative(day) ?? days.long(day)}
                  {...(lines.length > 1 && { sum: sum(lines) })}
                >
                  {lines.map((line) => (
                    <Row key={line.key} book={book} line={line} />
                  ))}
                </Part>
              ))}
              {!some.length && <Empty title={t('quiet')} />}
            </>
          )}
          {some.length > count && (
            <Button
              className="m-quiet"
              onClick={() => setDrawn({ of: about, count: count + step })}
            >
              {t('further')}
            </Button>
          )}
          {some.length > 0 && (
            <Button className="m-quiet" onClick={keep}>
              {t('save')}
            </Button>
          )}
        </Grow>
      </section>
    </div>
  );
}

const Part = ({
  title,
  sum,
  quiet,
  children,
}: {
  title: string;
  sum?: string;
  quiet?: boolean;
  children: ReactNode;
}) => (
  <section className="m-part" data-quiet={quiet || undefined}>
    <h3>
      <span>{title}</span>
      {sum && <span>{sum}</span>}
    </h3>
    <ul>{children}</ul>
  </section>
);

function Row({ line, day, book: { currency, rateOf } }: { line: Line; day?: string; book: Book }) {
  const t = useTranslations();
  const words = useWords();
  const show = useSheets();
  const { entry, trip } = line;
  // In the currency of the sums first, so that nobody has to work it out.
  const own = sumOf([line], currency, rateOf);
  const isForeign = line.currency !== currency && !own.others.length;
  const notes = [
    day,
    isForeign && words.money(line.minor, line.currency),
    trip && trip.tripTitle !== line.title && trip.tripTitle,
    entry?.repeat && t(`repeat.${entry.repeat}`),
    entry?.back && t('list.back', { amount: words.money(entry.back, line.currency) }),
  ].filter(Boolean);
  return (
    <li>
      <button
        type="button"
        onClick={() =>
          show((sheet) =>
            trip ? (
              <TripSheet
                {...sheet}
                line={line}
                own={isForeign ? words.money(own.minor, currency) : undefined}
              />
            ) : (
              <EntryForm {...sheet} line={line} />
            ),
          )
        }
      >
        <Icon name={kindIcons[line.kind]} />
        <span>
          <strong>{words.name(line)}</strong>
          {notes.length > 0 && <small>{notes.join(' · ')}</small>}
        </span>
        <b>
          {entry?.receipt && (
            <>
              <Icon name="receipt" />
              <span className="a-unseen">{t('receipt.has')}</span>
            </>
          )}
          {isForeign ? words.money(own.minor, currency) : words.money(line.minor, line.currency)}
        </b>
      </button>
    </li>
  );
}

/** What the address says, so that a reload shows the same. */
export const lookOf = ({ m, kind, q }: Record<string, unknown>): Look => ({
  m: typeof m === 'string' && /^\d{4}-\d\d$/.test(m) ? m : undefined,
  kind: allKinds.find((one) => one === kind),
  q: (typeof q === 'string' || typeof q === 'number') && q !== '' ? String(q) : undefined,
});
