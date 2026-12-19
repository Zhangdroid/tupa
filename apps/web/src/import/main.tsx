// The /i page: previews an import link in the browser and hands it to the app.
// Everything the link holds comes from the fragment, which browsers never
// send to a server, and this page makes no requests of its own. Text from the
// link is only ever rendered as text, never as markup.
//
// The card and the buttons are Liquid Glass components (src/components/
// liquid-glass), drawn here in the browser, since the preview exists only
// once the fragment has been read.

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { GlassButton, GlassCard } from '../components/liquid-glass';
import { formatMoney, formatRange, formatWhen, platformOf, schemeLink } from './format';
import { messagesFor, type Key, type Messages } from './messages';
import { readLink, type Preview, type Row } from './preview';

interface Site {
  app: string;
  tripApp: string;
  scheme: string;
  linkPath: string;
  appStoreUrl: string | undefined;
}

/** Deployment values the build writes into <meta name="tupa:…"> tags. */
function readSite(): Site {
  const meta = (name: string) =>
    document.querySelector<HTMLMetaElement>(`meta[name="tupa:${name}"]`)?.content ?? '';
  const appStoreUrl = meta('app-store-url');
  return {
    app: meta('app') || 'Tupa',
    tripApp: meta('trip-app') || 'Tupa Trip',
    scheme: meta('scheme') || 'tupa',
    linkPath: meta('link-path') || '/i',
    appStoreUrl: appStoreUrl === '' ? undefined : appStoreUrl,
  };
}

const ERROR_KEYS = {
  malformed: 'error.malformed',
  invalid: 'error.invalid',
  'too-large': 'error.tooLarge',
  'unsupported-version': 'error.version',
} as const satisfies Record<string, Key>;

function onHashChange(changed: () => void) {
  addEventListener('hashchange', changed);
  return () => removeEventListener('hashchange', changed);
}

/** The page's address, which changes when another link is opened on it. */
function useHref() {
  return useSyncExternalStore(onHashChange, () => location.href);
}

function Card({
  className,
  children,
  ...rest
}: {
  className: string;
  children: ReactNode;
  role?: string;
  'aria-labelledby'?: string;
}) {
  return (
    <GlassCard className={`lg-card card ${className}`} {...rest}>
      {children}
    </GlassCard>
  );
}

function ImportPage({ site, m }: { site: Site; m: Messages }) {
  const { t } = m;
  const href = useHref();
  const state = readLink(new URL(href).hash);

  useEffect(() => {
    document.title = t('page.title');
  }, [t]);

  if (state.status === 'empty') {
    return (
      <Card className="notice">
        <h1 className="title">{t('empty.title')}</h1>
        <p className="body">{t('empty.body')}</p>
        <p>
          <a href="/docs">{t('empty.docs')}</a>
        </p>
      </Card>
    );
  }
  if (state.status === 'error') {
    return (
      <Card className="notice" role="alert">
        <h1 className="title">{t('error.title')}</h1>
        <p className="body">{t(ERROR_KEYS[state.code])}</p>
      </Card>
    );
  }
  return (
    <>
      <PreviewCard preview={state.preview} m={m} />
      <Actions site={site} m={m} href={href} />
      <p className="note">{t('privacy.note')}</p>
    </>
  );
}

function PreviewCard({ preview, m }: { preview: Preview; m: Messages }) {
  const { t, locale } = m;
  let head: ReactNode;
  switch (preview.type) {
    case 'trip': {
      const dates =
        preview.start !== undefined && preview.end !== undefined
          ? formatRange(locale, preview.start, preview.end)
          : t('trip.noDates');
      head = (
        <>
          <p className="eyebrow">{t('trip.eyebrow')}</p>
          <h1 className="title" id="preview-title">
            {preview.title}
          </h1>
          <p className="meta">
            <span>{dates}</span>
            {preview.destination !== undefined && <span>{preview.destination}</span>}
          </p>
          <Facts
            label={t('facts.label')}
            entries={[
              [t('fact.days'), [String(preview.days)]],
              [t('fact.plans'), [String(preview.plans)]],
              [t('fact.ideas'), [String(preview.ideas)]],
              ...(preview.travelers > 0
                ? [[t('fact.travelers'), [String(preview.travelers)]] as const]
                : []),
            ]}
          />
        </>
      );
      break;
    }
    case 'add':
      head = (
        <>
          <p className="eyebrow">{t('add.eyebrow')}</p>
          <h1 className="title" id="preview-title">
            {t('add.title', { count: preview.count })}
          </h1>
          <ForTrip trip={preview.trip} m={m} />
        </>
      );
      break;
    case 'expenses':
      head = (
        <>
          <p className="eyebrow">{t('add.eyebrow')}</p>
          <h1 className="title" id="preview-title">
            {t('expenses.title', { count: preview.count })}
          </h1>
          <ForTrip trip={preview.trip} m={m} />
          <Facts
            label={t('facts.label')}
            entries={[
              [
                t('fact.total'),
                preview.totals.map(({ amount, currency }) => formatMoney(locale, amount, currency)),
              ],
            ]}
          />
        </>
      );
      break;
  }
  return (
    <Card className="preview" aria-labelledby="preview-title">
      {head}
      {preview.rows.length > 0 && (
        <ul className="rows" aria-label={t('list.label')}>
          {preview.rows.map((row, index) => (
            // Rows have no identity of their own; their order is fixed by the link.
            // oxlint-disable-next-line react/no-array-index-key
            <RowItem key={index} row={row} m={m} />
          ))}
        </ul>
      )}
      {preview.more > 0 && <p className="more">{t('more', { count: preview.more })}</p>}
    </Card>
  );
}

/** "For Japan in spring", when the link names the trip it is for. */
function ForTrip({ trip, m }: { trip: string | undefined; m: Messages }) {
  return trip === undefined ? null : <p className="meta">{m.t('for.trip', { trip })}</p>;
}

function Facts({
  label,
  entries,
}: {
  label: string;
  entries: readonly (readonly [string, readonly string[]])[];
}) {
  return (
    <dl className="facts" aria-label={label}>
      {entries.map(([term, values]) => (
        <div className="fact" key={term}>
          <dt>{term}</dt>
          {values.map((value) => (
            <dd key={value}>{value}</dd>
          ))}
        </div>
      ))}
    </dl>
  );
}

function RowItem({ row, m }: { row: Row; m: Messages }) {
  const { t, locale } = m;
  const meta = [
    row.detail,
    row.when === undefined
      ? row.kind === 'expense'
        ? undefined
        : t('row.idea')
      : formatWhen(locale, row.when),
  ].filter((part) => part !== undefined);
  return (
    <li className="row">
      <div className="row-text">
        <span className="row-title">{row.title}</span>
        {meta.map((part) => (
          <span className="row-meta" key={part}>
            {part}
          </span>
        ))}
      </div>
      {row.money !== undefined && (
        <span className="row-value">
          {formatMoney(locale, row.money.amount, row.money.currency)}
        </span>
      )}
    </li>
  );
}

function LinkButton({
  href,
  tone,
  children,
}: {
  href: string;
  tone: 'primary' | 'clear';
  children: string;
}) {
  return (
    <GlassButton
      asChild
      material={tone === 'primary' ? 'tinted' : 'clear'}
      size="lg"
      className={`lg-button ${tone}`}
    >
      <a href={href}>{children}</a>
    </GlassButton>
  );
}

function Actions({ site, m, href }: { site: Site; m: Messages; href: string }) {
  const { t } = m;
  const platform = platformOf(navigator.userAgent, navigator.maxTouchPoints);
  return (
    <section className="actions">
      {/* The link itself: universal links open the app from other apps, and
          touching and holding it offers the app on iOS. */}
      <LinkButton tone="primary" href={href}>
        {t('open.button')}
      </LinkButton>
      {platform === 'ios' ? (
        <>
          <p className="hint">{t('open.ios')}</p>
          {/* Safari keeps a universal link to the page it is on in the browser,
              so offer the app's own scheme too. It only works with the app installed. */}
          <LinkButton
            tone="clear"
            href={schemeLink(site.scheme, site.linkPath, new URL(href).hash)}
          >
            {t('open.scheme')}
          </LinkButton>
        </>
      ) : (
        <>
          <p className="hint">{t(platform === 'android' ? 'open.android' : 'open.other')}</p>
          <CopyButton m={m} href={href} />
        </>
      )}
      {site.appStoreUrl === undefined ? (
        <p className="install">{t('install.soon')}</p>
      ) : (
        <p className="install">
          <a href={site.appStoreUrl}>{t('install.store')}</a>
        </p>
      )}
    </section>
  );
}

function CopyButton({ m, href }: { m: Messages; href: string }) {
  const { t } = m;
  const [status, setStatus] = useState('');
  return (
    <>
      <GlassButton
        size="lg"
        className="lg-button clear"
        onClick={() => {
          navigator.clipboard.writeText(href).then(
            () => setStatus(t('copy.done')),
            () => setStatus(t('copy.failed')),
          );
        }}
      >
        {t('copy.button')}
      </GlassButton>
      <p className="status" role="status">
        {status}
      </p>
    </>
  );
}

const root = document.getElementById('import');
if (root !== null) {
  const site = readSite();
  const messages = messagesFor(navigator.languages, { app: site.app, tripApp: site.tripApp });
  document.documentElement.lang = messages.locale;
  root.replaceChildren();
  createRoot(root).render(<ImportPage site={site} m={messages} />);
}
