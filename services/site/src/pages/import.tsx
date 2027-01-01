import { Button, Card, TextField } from '@tupa/controls';
import { useEffect, useState } from 'react';
import type { Lang } from '../content';
import { docHref, pageHref } from '../address';
import { Lines, Words } from '../sections/Lines';
import { Model } from '../sections/Model';
import { type Link, type Preview, readLink, type Row } from './link';

const en = {
  tab: 'Open in Trip · Tupa',
  trip: 'A trip for you',
  forTrip: (name: string) => `For ${name}`,
  add: (n: number) => (n === 1 ? '*One plan* to add' : `*${n} plans* to add`),
  spent: (n: number) => (n === 1 ? '*One expense* to add' : `*${n} expenses* to add`),
  noDates: 'No dates yet',
  plans: (n: number) => (n === 1 ? '1 plan' : `${n} plans`),
  ideas: (n: number) => (n === 1 ? '1 idea' : `${n} ideas`),
  people: (n: number) => (n === 1 ? '1 traveler' : `${n} travelers`),
  idea: 'No day yet',
  more: (n: number) => `And ${n} more`,
  open: 'Open in Trip',
  direct: 'Trip didn’t open? Open it directly',
  server: 'Address of your Tupa server',
  example: 'my.example.com',
  onServer: 'Open on my server',
  wrong: 'Enter the address that you open Tupa at',
  none: 'No server yet? See how to set one up',
  phone: 'On an iPhone with Trip, this link opens in the app.',
  note: 'This preview was made in your browser. What is in the link was not sent to us.',
  empty: ['A link from your *assistant*', 'opens here'],
  emptyText:
    'Ask Claude, ChatGPT or Gemini to add something to Trip. You get a link, and this page shows what is in it.',
  guide: 'See how the connector works',
  sorry: ['This link', '*can’t be opened*'],
  problems: {
    damaged: 'It is incomplete or damaged. Ask your assistant to make it again.',
    large: 'It holds more than Trip can add at once. Ask your assistant for smaller parts.',
    newer: 'It was made for a newer version of Trip. Update the app, then open the link again.',
  },
  noscript:
    'This page shows what is in an import link. It needs JavaScript to read the link, which happens in your browser and sends nothing.',
};
const zh: typeof en = {
  tab: '在 Trip 中打开 · Tupa',
  trip: '给你的行程',
  forTrip: (name) => `加到“${name}”`,
  add: (n) => `要添加*${n} 项安排*`,
  spent: (n) => `要添加*${n} 笔花销*`,
  noDates: '还没定日期',
  plans: (n) => `${n} 项安排`,
  ideas: (n) => `${n} 个想法`,
  people: (n) => `${n} 人同行`,
  idea: '还没定哪天',
  more: (n) => `还有 ${n} 项`,
  open: '在 Trip 中打开',
  direct: '没有打开 Trip？直接打开',
  server: '你的 Tupa 服务器地址',
  example: 'my.example.com',
  onServer: '在我的服务器上打开',
  wrong: '填你平时打开 Tupa 的地址',
  none: '还没有服务器？看看怎么搭一个',
  phone: '在装了 Trip 的 iPhone 上，这个链接会直接打开应用。',
  note: '这个预览在你的浏览器里生成，链接里的内容没有发给我们。',
  empty: ['*助手*给你的链接，', '在这里打开'],
  emptyText:
    '让 Claude、ChatGPT 或 Gemini 把东西加到 Trip。你会拿到一个链接，这个页面会显示里面的内容。',
  guide: '看看连接器怎么用',
  sorry: ['这个链接', '*打不开*'],
  problems: {
    damaged: '链接不完整或已损坏，请让助手重新生成。',
    large: '内容太多，Trip 没法一次添加。请让助手分成几部分。',
    newer: '它是给更新版本的 Trip 用的。请先更新应用，再打开链接。',
  },
  noscript:
    '这个页面会显示导入链接里的内容。读取链接需要 JavaScript，这一步在你的浏览器里完成，不会发送任何内容。',
};
export const IMPORT = { en, zh };

/* Times are those of the place, so the time zone of the reader never moves them. */
const date = (value: string) => new Date(`${value.length > 10 ? value : `${value}T00:00`}Z`);
const DAY = { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' } as const;
const tag = { en: 'en', zh: 'zh-Hans' };
const when = (lang: Lang, value: string) =>
  new Intl.DateTimeFormat(tag[lang], {
    ...DAY,
    ...(value.length > 10 && { hour: 'numeric', minute: '2-digit' }),
  }).format(date(value));
const between = (lang: Lang, start: string, end: string) =>
  new Intl.DateTimeFormat(tag[lang], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).formatRange(date(start), date(end));
const cost = (lang: Lang, { amount, currency }: { amount: number; currency: string }) => {
  try {
    return new Intl.NumberFormat(tag[lang], { style: 'currency', currency }).format(amount);
  } catch {
    // Not a code that the browser knows.
    return `${amount} ${currency}`;
  }
};

const Rows = ({ of, lang }: { of: Row[]; lang: Lang }) => (
  <ul className="rows">
    {of.map((row, i) => (
      <li key={i}>
        <div>
          <b>{row.title}</b>
          <span>
            {[
              row.detail,
              row.when ? when(lang, row.when) : row.money ? undefined : IMPORT[lang].idea,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
        {row.money && <span className="t-num">{cost(lang, row.money)}</span>}
      </li>
    ))}
  </ul>
);

const Contents = ({ of, lang }: { of: Preview; lang: Lang }) => {
  const words = IMPORT[lang];
  const trip = of.type === 'trip';
  const facts = trip
    ? [
        of.start && of.end ? between(lang, of.start, of.end) : words.noDates,
        of.plans && words.plans(of.plans),
        of.ideas && words.ideas(of.ideas),
        of.travelers && words.people(of.travelers),
      ]
    : of.type === 'expenses'
      ? of.totals.map((total) => cost(lang, total))
      : [];
  return (
    <>
      <p className="t-small">{trip ? words.trip : of.trip && words.forTrip(of.trip)}</p>
      <h1 className="t-title">
        {trip ? (
          <strong>{of.title}</strong>
        ) : (
          <Words of={of.type === 'add' ? words.add(of.count) : words.spent(of.count)} />
        )}
      </h1>
      <p className="t-lead">{facts.filter(Boolean).join(' · ')}</p>
      {(of.rows.length > 0 || of.more > 0) && (
        <Card>
          <Rows of={of.rows} lang={lang} />
          {of.more > 0 && <p className="t-small">{words.more(of.more)}</p>}
        </Card>
      )}
    </>
  );
};

/** iPads say that they are a Mac, but a Mac has no touch screen. */
const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

/** Where Trip is on someone's own server. Undefined when this is no address. */
const tripAt = (typed: string) => {
  const text = typed.trim();
  const url = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  if (!text || !URL.canParse(url)) return undefined;
  const { origin, hostname } = new URL(url);
  return /\.|^localhost$/.test(hostname) ? `${origin}/trip/` : undefined;
};
const place = 'tupa.server';

/** Trip in the browser. The address stays in this browser, and what is in the link too. */
const OnServer = ({ lang, first }: { lang: Lang; first: boolean }) => {
  const words = IMPORT[lang];
  const [address, setAddress] = useState(() => localStorage.getItem(place) ?? '');
  const [wrong, setWrong] = useState(false);
  return (
    <form
      className="on-server"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const trip = tripAt(address);
        setWrong(!trip);
        if (!trip) return;
        localStorage.setItem(place, address.trim());
        location.assign(trip + location.hash);
      }}
    >
      <TextField
        label={words.server}
        example={words.example}
        inputMode="url"
        autoCapitalize="none"
        autoComplete="url"
        spellCheck={false}
        value={address}
        error={wrong ? words.wrong : null}
        onChange={(event) => {
          setAddress(event.target.value);
          setWrong(false);
        }}
      />
      <Button type="submit" variant={first ? 'primary' : 'default'}>
        {words.onServer}
      </Button>
    </form>
  );
};

const Actions = ({ lang }: { lang: Lang }) => {
  const words = IMPORT[lang];
  const { hash, href } = location;
  const ios = isIos();
  return (
    <div className="ways">
      {ios && (
        <>
          {/* Safari stays in the browser for a link to the website it is on. The app has its own. */}
          <a className="cta" href={href}>
            {words.open}
          </a>
          <a href={`tupa-trip://i${hash}`}>{words.direct}</a>
        </>
      )}
      <OnServer lang={lang} first={!ios} />
      <a href={pageHref('install')}>{words.none}</a>
      <p>
        {!ios && words.phone} {words.note}
      </p>
    </div>
  );
};

export const Import = ({ lang }: { lang: Lang }) => {
  const words = IMPORT[lang];
  // Null while it is being read.
  const [link, setLink] = useState<Link | null>(null);
  useEffect(() => {
    let current = 0;
    const read = async () => {
      const turn = ++current;
      const found = await readLink(location.hash);
      if (turn === current) setLink(found);
    };
    void read();
    const onChange = () => void read();
    addEventListener('hashchange', onChange);
    return () => {
      current = -1;
      removeEventListener('hashchange', onChange);
    };
  }, []);
  return (
    <div className="wide import" aria-live="polite" data-beside={link === null ? undefined : ''}>
      {link === null ? (
        <noscript>
          <p className="t-lead">{words.noscript}</p>
        </noscript>
      ) : link && 'preview' in link ? (
        <>
          <div>
            <Contents of={link.preview} lang={lang} />
          </div>
          <Actions lang={lang} />
        </>
      ) : (
        <>
          <div>
            <h1 className="t-title">
              <Lines of={link ? words.sorry : words.empty} />
            </h1>
            <p className="t-lead">{link ? words.problems[link.problem] : words.emptyText}</p>
            <p>
              <a href={docHref('trip-connector')}>{words.guide}</a>
            </p>
          </div>
          <div className="posted">
            <Model name="letter" />
          </div>
        </>
      )}
    </div>
  );
};
