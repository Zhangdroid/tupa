import { createRoot, hydrateRoot } from 'react-dom/client';
import type { PageName } from '../address';
import { spoken } from '../language';
import { Page } from './Page';
import '@tupa/controls/styles.css';
import '../drawn.css';
import '../style.css';
import './pages.css';

const { documentElement: html } = document;
const root = document.getElementById('root')!;
const page = html.dataset['page'] as PageName;
/** The page of the docs that this address stands for. */
const doc = /\/docs\/([a-z-]+)(\.html)?$/.exec(location.pathname)?.[1] ?? 'index';
const docs = page === 'docs' ? (await import('../docs')).open(doc) : undefined;

// The file holds the English page. Another language takes its place before anything is shown.
if (root.firstElementChild && spoken() === 'en')
  hydrateRoot(root, <Page page={page} docs={docs} first={() => 'en'} />);
else {
  root.replaceChildren();
  createRoot(root).render(<Page page={page} docs={docs} />);
}
requestAnimationFrame(() => {
  html.setAttribute('data-ready', '');
  // Content that was not there yet when the browser looked for the part in the address.
  if (page !== 'i') document.getElementById(location.hash.slice(1))?.scrollIntoView();
});
