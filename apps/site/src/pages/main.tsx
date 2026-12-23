import { createRoot, hydrateRoot } from 'react-dom/client';
import type { PageName } from '../address';
import { arrive } from '../arrive';
import { countHere } from '../count';
import { Page } from './Page';
import '@tupa/controls/styles.css';
import '@tupa/controls/site.css';
import '../drawn.css';
import '../style.css';
import '../door.css';
import '../sections/model.css';
import './pages.css';
import './apps.css';
import './install.css';

const { documentElement: html } = document;
const root = document.getElementById('root')!;
const page = html.dataset['page'] as PageName;
// The address of an import link holds a trip, so nothing on that page may send anything.
if (page !== 'i') countHere();
/** The page of the docs that this address stands for. */
const doc = /\/docs\/([a-z-]+)(\.html)?$/.exec(location.pathname)?.[1] ?? 'index';
const docs = page === 'docs' ? (await import('../docs')).open(doc) : undefined;

// The file holds the English page, and another language takes its place before anything is shown. The
// elements stay the same ones, or the move from the page before would end at once.
if (root.firstElementChild) hydrateRoot(root, <Page page={page} docs={docs} first={() => 'en'} />);
else createRoot(root).render(<Page page={page} docs={docs} />);
requestAnimationFrame(() => {
  html.setAttribute('data-ready', '');
  // Content that was not there yet when the browser looked for the part in the address.
  if (page !== 'i') document.getElementById(location.hash.slice(1))?.scrollIntoView();
  // The list of the docs stays where it is.
  arrive(doc === 'index' ? '.t-main > :not(footer)' : '.guide > :is(header, .parts)');
});
