import { Link, useNavigate } from '@tanstack/react-router';
import { useSheets } from '@tupa/app-web/form';
import { HomePage } from '@tupa/app-web/home';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import { SettingsSheet } from '@tupa/app-web/settings';
import { today } from '@tupa/app-web/time';
import {
  Button,
  Chip,
  ChipSelect,
  Ground,
  Grow,
  Headline,
  Icon,
  Progress,
  SearchField,
  usePrefersDark,
} from '@tupa/controls';
import { Wall } from '@tupa/scenes/wall';
import { useDeferredValue, useMemo, useState } from 'react';
import { useRecords } from '@tupa/app-web/records';
import { putOff } from '../core/actions';
import { greet } from '../core/greeting';
import { useChanges } from './changes';
import {
  findPages,
  isBegun,
  fits,
  limits,
  limitsOf,
  minutesLeft,
  shareOf,
  showing,
  shows,
  type Limit,
  type Page,
  type Show,
} from '../core/model';
import { KeepSheet } from './keep-sheet';
import { useLibrary } from './library';
import { Shot, Thumb, travel } from './picture';
import { useWordsOf } from './texts';
import { useWords } from './words';

export interface Look {
  show?: Exclude<Show, 'unread'> | undefined;
  only?: Limit | undefined;
  q?: string | undefined;
}
/** A full board. A press on its end brings as many more. */
const onBoard = 60;
/** How far a list was opened, so it is as long as before when someone comes back to it. */
const opened = { list: '', count: onBoard };

export function Home({ look }: { look: Look }) {
  const t = useTranslations();
  const show = useSheets();
  const { pages, known } = useLibrary();
  return (
    <HomePage
      title={pages.length ? t('home.title') : undefined}
      door={known && !pages.length}
      onSettings={() => show((sheet) => <SettingsSheet {...sheet} />)}
    >
      {pages.length ? (
        <Pages look={look} />
      ) : !known ? (
        <div aria-busy="true" />
      ) : (
        <div className="none">
          <LitWindow />
          <div data-quiet>
            <h1 className="t-title">{t('home.empty')}</h1>
            <p>{t('home.emptyBody')}</p>
            <Button variant="primary" onClick={() => show((sheet) => <KeepSheet {...sheet} />)}>
              {t('nav.add')}
            </Button>
          </div>
        </div>
      )}
    </HomePage>
  );
}

const lit = [1];
/** The wall draws what stands in its window from the shared scene of that name. */
function LitWindow() {
  const dark = usePrefersDark();
  return (
    <div className="cl-window" aria-hidden="true">
      <Wall dark={dark} lamps={lit} rim={24}>
        <div data-opening>
          <Icon name="notebook" />
        </div>
      </Wall>
      <Ground light="50%" />
    </div>
  );
}

function Pages({ look }: { look: Look }) {
  const t = useTranslations('list');
  const navigate = useNavigate();
  const { pages } = useLibrary();
  const { show = 'unread', only, q = '' } = look;
  const change = (next: Look) => {
    const { show, only, q } = { ...look, ...next };
    void navigate({
      to: '/',
      search: { show, only, q: q || undefined },
      ...{ replace: true, resetScroll: false, viewTransition: false },
    });
  };
  const greeting = useMemo(() => greet(pages, today(), new Date().getHours()), [pages]);
  const isPlain = show === 'unread' && !only && !q;

  // Looking for something means everything that was kept.
  const query = useDeferredValue(q);
  const isAsked = Boolean(query.trim());
  const [isSearching, setSearching] = useState(false);
  const { textOf, isReading, missing } = useWordsOf(pages, isSearching || query.trim().length > 1);
  const all = isAsked ? pages : showing(pages, show);
  const some = only && !isAsked ? fits(all, only) : all;
  const front = isPlain ? greeting.page?.id : undefined;
  const found = findPages(some, query, textOf).filter(({ page }) => page.id !== front);
  // One that is chosen stays, also when its last page has gone.
  const useful = limitsOf(all);
  const choices = limits.filter((limit) => useful.includes(limit) || limit === only);
  const chips = shows.filter(
    (one) => one === 'unread' || one === show || showing(pages, one).length,
  );
  const list = `${show} ${only} ${query}`;
  const [count, setCount] = useState(opened.list === list ? opened.count : onBoard);
  const [listed, setListed] = useState(list);
  if (listed !== list) {
    setListed(list);
    setCount(onBoard);
  }
  Object.assign(opened, { list, count });
  return (
    <>
      <Grow>{isPlain && <Front {...greeting} />}</Grow>
      <div className="cl-tools" role="search" onFocus={() => setSearching(true)}>
        <SearchField
          label={t('search')}
          clearLabel={t('clear')}
          value={q}
          onValueChange={(q) => change({ q })}
        />
        {!q.trim() && choices.length > 0 && (
          <ChipSelect
            label={t('length')}
            items={[
              { value: 'all', label: t('all') },
              ...choices.map((limit) => ({
                value: String(limit),
                label: t('upTo', { minutes: limit }),
                count: String(fits(all, limit).length),
              })),
            ]}
            value={String(only ?? 'all')}
            none="all"
            onValueChange={(value) =>
              change({ only: limits.find((limit) => String(limit) === value) })
            }
          />
        )}
        {!q.trim() && chips.length > 1 && (
          <div className="cl-chips" role="group" aria-label={t('show')}>
            {chips.map((one) => (
              <Chip
                key={one}
                pressed={show === one}
                onPressedChange={() =>
                  change({ show: one === 'unread' ? undefined : one, only: undefined })
                }
              >
                {t(one)}
              </Chip>
            ))}
          </div>
        )}
      </div>
      <Grow>
        {show === 'marked' && !q.trim() ? (
          <Marked pages={some} />
        ) : found.length ? (
          <ul className="cl-board">
            {found.slice(0, count).map(({ page, line }) => (
              <li key={page.id}>
                <Row page={page} line={line} find={line && query} />
              </li>
            ))}
          </ul>
        ) : isAsked && isReading ? (
          <div aria-busy="true" />
        ) : (
          !front && <Empty title={t(q ? 'nothing' : show === 'unread' ? 'allRead' : 'none')} />
        )}
        {found.length > count && !(show === 'marked' && !isAsked) && (
          <div className="cl-rest">
            <Button onClick={() => setCount(count + onBoard)}>
              {t('more', { count: found.length - count })}
            </Button>
          </div>
        )}
        {isAsked && missing > 0 && <p className="cl-rest">{t('away', { count: missing })}</p>}
      </Grow>
    </>
  );
}

/** What to read now, and one sentence about it. */
function Front({ text, values, page }: ReturnType<typeof greet>) {
  const t = useTranslations();
  const store = useRecords();
  const { failed } = useChanges();
  const navigate = useNavigate();
  const { pages } = useLibrary();
  const isOnly = pages.filter(({ read }) => !read).length < 2;
  const words = useWords();
  const { day, ...rest } = values;
  const said = t(`greeting.${text}`, { ...rest, ...(day && { month: words.month(day) }) });
  if (!page)
    return (
      <div className="cl-front" data-alone="">
        <div>
          <Headline as="h2" of={said} lit />
        </div>
      </div>
    );
  const origin = [page.site, words.origin(page)].filter(Boolean).join(' · ');
  return (
    <div className="cl-front" data-picture={page.cover ? '' : undefined}>
      <div>
        <Headline as="h2" of={said} lit />
        <Link to="/$pageId" params={{ pageId: page.id }} className="cl-first">
          <b className="t-heading">{page.title}</b>
          <span>{origin}</span>
          {page.excerpt && <q>{page.excerpt}</q>}
        </Link>
        <div className="cl-do">
          <Button
            variant="primary"
            onClick={() => void navigate({ to: '/$pageId', params: { pageId: page.id } })}
          >
            {t(isBegun(page) ? 'home.goOn' : page.state === 'none' ? 'home.look' : 'home.read')}
          </Button>
          {!isOnly && (
            <Button
              onClick={() => void putOff(store, page, new Date().toISOString()).catch(failed)}
            >
              {t('home.other')}
            </Button>
          )}
        </div>
      </div>
      {page.cover && (
        <Link to="/$pageId" params={{ pageId: page.id }} tabIndex={-1} aria-hidden="true">
          <span style={travel(page)}>
            <Shot picture={page.cover} />
          </span>
        </Link>
      )}
    </div>
  );
}

/** One page in one line, like a train on the board of a station. */
function Row({
  page,
  line,
  find,
}: {
  page: Page;
  line?: string | undefined;
  /** The page opens where these words are. */
  find?: string | undefined;
}) {
  const t = useTranslations('list');
  const words = useWords();
  return (
    <Link
      to="/$pageId"
      params={{ pageId: page.id }}
      search={find ? { find } : {}}
      className="cl-row"
    >
      <span className="cl-time">
        {page.minutes ? (
          <>
            <b>{minutesLeft(page)}</b> <small>{t('min')}</small>
          </>
        ) : page.state === 'none' ? (
          <small>{t('link')}</small>
        ) : (
          <span role="img" aria-label={t('coming')} aria-busy="true">
            <Icon name="hourglass" />
          </span>
        )}
      </span>
      <span className="cl-words">
        <b>{page.title}</b>
        <span>
          {page.loved && (
            <span role="img" aria-label={t('loved')} className="cl-star">
              <Icon name="star" />
            </span>
          )}
          {page.site}
          {page.read && ` · ${words.day(page.read)}`}
        </span>
        {line && <q>{line}</q>}
        {isBegun(page) && <Progress value={shareOf(page)} aria-label={t('begun')} />}
      </span>
      <Thumb page={page} />
    </Link>
  );
}

/** Every line that was marked, under the page it comes from. */
function Marked({ pages }: { pages: readonly Page[] }) {
  return (
    <div className="cl-marked">
      {pages.map((page) => (
        <section key={page.id}>
          <Link to="/$pageId" params={{ pageId: page.id }}>
            <Thumb page={page} />
            <span>
              <h2 className="t-heading">{page.title}</h2>
              <span>{page.site}</span>
            </span>
          </Link>
          <ul>
            {page.marks.map(({ id, quote, thought }) => (
              <li key={id}>
                <Link to="/$pageId" params={{ pageId: page.id }} search={{ mark: id }}>
                  <b>{quote}</b>
                  {thought && <span>{thought}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
