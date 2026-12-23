import { Ground, usePrefersDark } from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { type ReactNode, useLayoutEffect, useMemo, useState } from 'react';
import apps from 'virtual:apps';
import { DEMO, docHref, homeHref, iconHref } from '../address';
import { type Phone, readStatus, type Status, type Step } from '../apps/status';
import type { Lang } from '../content';
import { Headline } from '../sections/Headline';
import { Words } from '../sections/Lines';

const en = {
  tab: 'Apps · Tupa',
  title: ['Every app,', '*and where it runs*'],
  lead: 'All of them share *your own server*. The web apps come with it, and the phone apps *follow one by one*.',
  app: 'App',
  web: 'Web',
  ios: 'iPhone',
  android: 'Android',
  ready: 'Ready',
  demo: 'Try the demo',
  sold: 'Version {0}',
  store: 'App Store',
  play: 'Google Play',
  coming: 'In the making',
  waiting: 'Waiting for review',
  review: 'In review',
  approved: 'Approved, out soon',
  next: {
    coming: '{0} is in the making',
    waiting: '{0} is waiting for review',
    review: '{0} is in review',
    approved: '{0} is approved, out soon',
  } satisfies Record<Step, string>,
  alone: '{0} works without a server',
  none: 'Not yet',
  unknown: 'Can’t be checked now',
  checked: 'The stores were checked {0}.',
  just: 'just now',
  more: 'Missing one?',
  build: 'Let your AI build it',
  ideas: 'See what else we have in mind',
};
const zh: typeof en = {
  tab: '应用 · Tupa',
  title: ['所有应用，', '*都能在哪儿用*'],
  lead: '它们共用*你自己的服务器*。网页版装好服务器就有，手机版*陆续上架*。',
  app: '应用',
  web: '网页',
  ios: 'iPhone',
  android: '安卓',
  ready: '可以用了',
  demo: '试试演示',
  sold: '版本 {0}',
  store: 'App Store',
  play: 'Google Play',
  coming: '制作中',
  waiting: '等待审核',
  review: '审核中',
  approved: '已过审，即将发布',
  next: {
    coming: '{0} 制作中',
    waiting: '{0} 等待审核',
    review: '{0} 审核中',
    approved: '{0} 已过审，即将发布',
  },
  alone: '{0} 不连服务器',
  none: '还没有',
  unknown: '暂时查不到',
  checked: '商店的状态{0}查过。',
  just: '刚刚',
  more: '没有你想要的？',
  build: '让你的 AI 做一个',
  ideas: '看看我们还想做什么',
};
export const APPS = { en, zh };

const fill = (text: string, value: string) => text.replace('{0}', value);
const ago = (time: number, lang: Lang, just: string) => {
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 1) return just;
  const format = new Intl.RelativeTimeFormat(lang === 'zh' ? 'zh-Hans' : 'en');
  if (minutes < 60) return format.format(-minutes, 'minute');
  if (minutes < 48 * 60) return format.format(-Math.round(minutes / 60), 'hour');
  return format.format(-Math.round(minutes / 60 / 24), 'day');
};

/** How a place stands: a window with its light on, one where someone is at work, or a dark one. */
type Light = 'on' | 'soon' | 'off';
const Place = ({ name, light, children }: { name: string; light: Light; children: ReactNode }) => (
  <td data-label={name}>
    <i data-light={light} aria-hidden="true" />
    <div>{children}</div>
  </td>
);

/** The first iPhone app that works with a server, where an older one was in the store before. */
const SERVER_SINCE: Record<string, string> = { trip: '2' };

const PhonePlace = ({
  app,
  name,
  store,
  of,
  words,
}: {
  app: string;
  name: string;
  store: string;
  of: Phone | null | undefined;
  words: typeof en;
}) => {
  if (!of)
    return (
      <Place name={name} light="off">
        <span>{of === null ? words.none : words.unknown}</span>
      </Place>
    );
  const { store: sold, next } = of;
  if (!sold)
    return (
      <Place name={name} light="soon">
        <b>{words[next?.state ?? 'coming']}</b>
      </Place>
    );
  return (
    <Place name={name} light="on">
      <b>{fill(words.sold, sold.version)}</b>
      <a href={sold.url}>{store}</a>
      {name === words.ios && parseInt(sold.version) < Number(SERVER_SINCE[app] ?? 0) && (
        <span>{fill(words.alone, sold.version)}</span>
      )}
      {next && <span>{fill(words.next[next.state], next.version ?? '')}</span>}
    </Place>
  );
};

/** Windows in a row of the wall, and how many it has at least. The renderer draws up to 16. */
const ROW = 4;
const WINDOWS = Math.min(16, Math.max(ROW * 2, Math.ceil(apps.length / ROW) * ROW));

export const Apps = ({ lang }: { lang: Lang }) => {
  const words = APPS[lang];
  const dark = usePrefersDark();
  const [status, setStatus] = useState<Status>();
  // The file is written without it. This runs before the page is shown.
  useLayoutEffect(() => setStatus(readStatus(document.getElementById('status')?.textContent)), []);
  const [near, setNear] = useState<string>();
  const lamps = useMemo(
    () =>
      Array.from({ length: WINDOWS }, (_, at) => {
        const app = apps[at];
        return app ? (!near || near === app.id ? 1 : 0.35) : 0;
      }),
    [near],
  );
  return (
    <div className="wide all-apps">
      <header>
        <Headline as="h1" of={words.title} />
        <p className="t-lead">
          <Words of={words.lead} />
        </p>
      </header>
      <div className="lit-wall">
        <Wall dark={dark} lamps={lamps}>
          <nav className="t-arches" aria-label={words.app}>
            {Array.from({ length: WINDOWS }, (_, at) => {
              const app = apps[at];
              if (!app)
                return (
                  <div key={at} aria-hidden="true">
                    <span className="t-opening" data-opening />
                  </div>
                );
              return (
                <a
                  key={app.id}
                  href={`#app-${app.id}`}
                  onPointerEnter={() => setNear(app.id)}
                  onPointerLeave={() => setNear(undefined)}
                >
                  <span className="t-opening" data-opening>
                    <img src={iconHref(app.id)} alt="" width="64" height="64" />
                  </span>
                  <span className="t-band" data-band>
                    {app.name[lang]}
                  </span>
                </a>
              );
            })}
          </nav>
        </Wall>
      </div>
      <Ground />
      <table>
        <thead>
          <tr>
            <th scope="col">{words.app}</th>
            <th scope="col">{words.web}</th>
            <th scope="col">{words.ios}</th>
            <th scope="col">{words.android}</th>
          </tr>
        </thead>
        <tbody>
          {apps.map(({ id, path, name, about }) => (
            <tr
              key={id}
              id={`app-${id}`}
              onPointerEnter={() => setNear(id)}
              onPointerLeave={() => setNear(undefined)}
            >
              <th scope="row">
                <span className="t-heading">{name[lang]}</span>
                <span>{about[lang]}</span>
              </th>
              <Place name={words.web} light="on">
                <b>{words.ready}</b>
                <a href={`${DEMO}/${path && `${path}/`}`}>{words.demo}</a>
              </Place>
              <PhonePlace
                app={id}
                name={words.ios}
                store={words.store}
                of={status?.of(id, 'ios')}
                words={words}
              />
              <PhonePlace
                app={id}
                name={words.android}
                store={words.play}
                of={status?.of(id, 'android')}
                words={words}
              />
            </tr>
          ))}
        </tbody>
      </table>
      <div className="apps-end">
        <p>
          <b>{words.more}</b> <a href={docHref('build')}>{words.build}</a>
          <a href={homeHref('apps')}>{words.ideas}</a>
        </p>
        {status && (
          <p className="t-small">{fill(words.checked, ago(status.checkedAt, lang, words.just))}</p>
        )}
      </div>
    </div>
  );
};
