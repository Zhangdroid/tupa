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

// The file holds the English page. Another language takes its place before anything is shown.
if (root.firstElementChild && spoken() === 'en')
  hydrateRoot(root, <Page page={page} first={() => 'en'} />);
else {
  root.replaceChildren();
  createRoot(root).render(<Page page={page} />);
}
requestAnimationFrame(() => {
  html.setAttribute('data-ready', '');
  // Content that was not there yet when the browser looked for the part in the address.
  if (page !== 'i') document.getElementById(location.hash.slice(1))?.scrollIntoView();
});
